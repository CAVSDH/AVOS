#include "RoutingGraph.h"
#include "GainProcessor.h"
#include "PannerProcessor.h"
#include "MixMinusBus.h"
#include "GateProcessor.h"  

#include "EngineWebSocketServer.h"
#include "EngineAudioCallback.h"
#include "AppSourceDetector.h"
#include <juce_audio_processors/juce_audio_processors.h>
#include <iostream>
#include <thread>
#include <chrono>
#include <atomic>
#include <algorithm>
#include "AppSourceDetector.h"
#include <map>
#include "CompressorProcessor.h"

std::string renderMeterBar(float level, int width = 15) {
    int filled = static_cast<int>(level * width * 6.0f);
    filled = std::min(width, std::max(0, filled));

    std::string bar = "[";
    for (int i = 0; i < width; ++i) {
        if (i < filled) bar += "=";
        else bar += " ";
    }
    bar += "]";
    return bar;
}

int main()
{
    juce::ScopedJuceInitialiser_GUI gui;

    RoutingGraph routingGraph;

    juce::AudioDeviceManager deviceManager;

    juce::AudioDeviceManager::AudioDeviceSetup setup;
    deviceManager.getAudioDeviceSetup(setup);

    setup.outputDeviceName = "CABLE Input (VB-Audio Virtual Cable)";
    setup.outputChannels.clear();
    setup.outputChannels.setRange(0, 2, true);
    setup.useDefaultOutputChannels = false;

    juce::String result = deviceManager.initialise(2, 2, nullptr, true, {}, &setup);

    if (result.isNotEmpty())
    {
        std::cerr << "Failed to initialise audio device with virtual cable: " << result << std::endl;
        deviceManager.initialiseWithDefaultDevices(2, 2);
    }

    if (auto* device = deviceManager.getCurrentAudioDevice())
    {
        std::cout << "Active output device: " << device->getName() << std::endl;
        std::cout << "Active output channels: " << device->getOutputChannelNames().joinIntoString(", ") << std::endl;
    }
    // CHANGED: EngineAudioCallback + addAudioCallback moved up here — BEFORE any
    // graph nodes are created or connected. addAudioCallback triggers
    // audioDeviceAboutToStart(), which calls routingGraph.prepare(), which is what
    // actually gives the graph's input/output I/O nodes a real channel count.
    // Doing this first means every connect() call below happens against
    // properly-configured I/O nodes, instead of nodes that still think they have 0 channels.
    EngineAudioCallback callback(routingGraph);
    deviceManager.addAudioCallback(&callback);

    EngineWebSocketServer wsServer(routingGraph);

    wsServer.setDeviceListProvider([&deviceManager]() -> juce::StringArray
    {
        juce::StringArray devices;
        if (auto* type = deviceManager.getCurrentDeviceTypeObject())
        {
            devices.addArray(type->getDeviceNames(true));
            devices.addArray(type->getDeviceNames(false));
        }
        return devices;
    });

    wsServer.start();

    //gain
    auto gainPtr = std::make_unique<GainProcessor>(1);
    GainProcessor* gain = gainPtr.get();
    auto gainID = routingGraph.addNode(std::move(gainPtr));

    //gate
    auto gatePtr = std::make_unique<GateProcessor>(1);   // mono, same reasoning as GainProcessor(1)
    GateProcessor* gate = gatePtr.get();
    auto gateID = routingGraph.addNode(std::move(gatePtr));

    //compressor
    auto compPtr = std::make_unique<CompressorProcessor>(1); //mono, same as gain and gate
    CompressorProcessor* comp = compPtr.get();
    auto compID = routingGraph.addNode(std::move(compPtr));

    //panner
    auto pannerPtr = std::make_unique<PannerProcessor>();
    PannerProcessor* panner = pannerPtr.get();
    auto pannerID = routingGraph.addNode(std::move(pannerPtr));

    wsServer.registerParam("gain-1", "gain", [gain](float v) { gain->setGain(v); });
    wsServer.registerParam("panner-1", "pan", [panner](float v) { panner->setPanner(v); });
    wsServer.registerParam("gate-1", "threshold", [gate](float v) { gate->setThresholdDb(v); });
    wsServer.registerParam("compressor-1", "threshold", [comp] (float v) { comp->setThresholdDb(v); });
    wsServer.registerParam("compressor-1", "ratio", [comp] (float v) { comp->setRatio(v); });

    //connect mic (input)-> gain -> gate -> panner -> speakers (output)
    bool ok1 = routingGraph.connect(routingGraph.getAudioInputNodeID(), 0, gainID, 0);
    bool ok1b = routingGraph.connect(gainID, 0, gateID, 0);
    bool ok2 = routingGraph.connect(gateID, 0, compID, 0);
    bool ok2b = routingGraph.connect(compID, 0, pannerID, 0);
    bool ok3 = routingGraph.connect(pannerID, 0, routingGraph.getAudioOutputNodeID(), 0);
        bool ok3b = routingGraph.connect(pannerID, 1, routingGraph.getAudioOutputNodeID(), 1); 

    std::cout << "mic->gain: " << ok1
        << ", gain->gate: " << ok1b
        << ", gate->panner: " << ok2
        << ", comp->panner: " << ok2b
        << ", panner->output: " << ok3 << std::endl;

    using Kind = EngineWebSocketServer::EndpointKind;   // CHANGED: convenience alias

    wsServer.registerEndpoint("mic-1", routingGraph.getAudioInputNodeID(), 0, Kind::Source);
    wsServer.registerEndpoint("gain-1", gainID, 0, Kind::Internal);       // CHANGED: now tagged Internal — hidden from UI
    wsServer.registerEndpoint("gate-1", gateID, 0, Kind::Internal); 
    wsServer.registerEndpoint("compressor-1", compID, 0, Kind::Internal);
    wsServer.registerEndpoint("panner-1", pannerID, 0, Kind::Internal);   // CHANGED: same
    wsServer.registerEndpoint("speaker-out", routingGraph.getAudioOutputNodeID(), 0, Kind::Destination);

    //mixminus
    auto mixMinusPtr = std::make_unique<MixMinusBus>(2);
    MixMinusBus* mixMinus = mixMinusPtr.get();
    auto mixMinusID = routingGraph.addNode(std::move(mixMinusPtr));
    mixMinus->setExcludedChannel(1);

    bool ok4 = routingGraph.connect(routingGraph.getAudioInputNodeID(), 0, mixMinusID, 0);
    bool ok5 = routingGraph.connect(routingGraph.getAudioInputNodeID(), 1, mixMinusID, 1);
    // bool ok6 = routingGraph.connect(mixMinusID, 0, routingGraph.getAudioOutputNodeID(), 1);

    std::cout << "mic->mixMinus[0]: " << ok4
            << ", mic->mixMinus[1]: " << ok5
            // << ", mixMinus->output[1]: " << ok6
            << std::endl;

    wsServer.registerEndpoint("zoomSend-1", routingGraph.getAudioOutputNodeID(), 1, Kind::Destination);
    wsServer.registerEndpoint("mixminus-1", mixMinusID, 0, Kind::Source);

    std::atomic<bool> levelsRunning{true};
    std::thread levelsThread([&]()
    {
        while (levelsRunning)
        {
            float micLevel = callback.inputMeter.getLevel();
            float outLevel = callback.outputMeter.getLevel();

            wsServer.broadcastLevels("mic-1", callback.inputMeter.takePeak(), micLevel);
            wsServer.broadcastLevels("speaker-out", callback.outputMeter.takePeak(), outLevel);

            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
    });

    //detection pt 2: check apps with audio every 2 secs, print only when list changes
    std::atomic<bool> detectorRunning{true};
    std::thread detectorThread([&]() {
        std::string lastList;
        int tick = 0;
        while (detectorRunning)
        {
            //every 100ms: merge sessions by app (chrome often has several)
            std::map<std::string, bool> apps; //exe name -> playing?
            std::map<std::string, float> peaks; //exe name -> loudest session
            for (const auto& app : listAudioApps())
            {
                apps[app.exe] = apps[app.exe] || app.active;
                peaks[app.exe] = std::max(peaks[app.exe], app.peak);
            }

            //Live meter for each app box (same msg type as mic-1 / speaker-out)
            for (const auto& [exe, peak] : peaks)
                wsServer.broadcastLevels("app:" + exe, peak, peak);

            //Live meter for each device  box
            auto devices = listAudioDevices();
            for (const auto& dev: devices)
            {
                std::string devId = std::string("dev:") + (dev.isInput ? "in:" : "out:") + dev.name;
                wsServer.broadcastLevels(devId, dev.peak, dev.peak);
            }

            //every 0.5 secs: send windows' current volumes so ui sliders can follow
            if (tick % 5 == 0)
            {
                juce::Array<juce::var> list;
                for (auto& [id, volume] : readVolumes())
                {
                    juce::DynamicObject::Ptr item = new juce::DynamicObject();
                    item->setProperty("id", juce::String(id));
                    item->setProperty("volume", volume);
                    list.add(juce::var(item.get()));
                }
                juce::DynamicObject::Ptr msg = new juce::DynamicObject();
                msg->setProperty("type", "volumes");
                msg->setProperty("volumes", list);
                wsServer.broadcast(juce::JSON::toString(juce::var(msg.get())).toStdString());
            }

            //print + send the app and device lists every 2 secs
            if (tick % 20 == 0)
            {
                std::string list;
                for (const auto& [exe, playing] : apps)
                    list += exe + (playing ? " (playing)" : "") + "\n";
                if (list != lastList)
                {
                    std::cout << "\n--- Apps with audio ---\n" << (list.empty() ? "(none)\n" : list) << std::flush;
                    lastList = list;
                }

                //detection step 3: send list to UI as JSON
                juce::Array<juce::var> appArray;
                for (const auto& [exe, playing] : apps)
                {
                    juce::DynamicObject::Ptr a = new juce::DynamicObject();
                    a->setProperty("id", juce::String("app:" + exe));
                    a->setProperty("name", juce::String(exe));
                    a->setProperty("active", playing);
                    appArray.add(juce::var(a.get()));
                }
                juce::DynamicObject::Ptr msg = new juce::DynamicObject();
                msg->setProperty("type", "audioApps");
                msg->setProperty("apps", appArray);
                wsServer.broadcast(juce::JSON::toString(juce::var(msg.get()), true).toStdString());

                //hardware detection: send mics and speakers as their own list
                juce::Array<juce::var> devArray;
                for (const auto& dev : devices)
                {
                    juce::DynamicObject::Ptr d = new juce::DynamicObject();
                    d->setProperty("id", juce::String(std::string("dev:") + (dev.isInput ? "in:" : "out:") + dev.name));
                    d->setProperty("name", juce::String(dev.name));
                    d->setProperty("kind", dev.isInput ? "source" : "destination");
                    devArray.add(juce::var(d.get()));
                }
                juce::DynamicObject::Ptr devMsg = new juce::DynamicObject();
                devMsg->setProperty("type", "audioDevices");
                devMsg->setProperty("devices", devArray);
                wsServer.broadcast(juce::JSON::toString(juce::var(devMsg.get()), true).toStdString());
            }
            
            ++tick;
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
    });

    std::cout << "========================================" << std::endl;
    std::cout << "  AVOS Audio Engine: Pan & Gain Demo   " << std::endl;
    std::cout << "========================================" << std::endl;

    auto runInteractiveStage = [&](const std::string& label) {
        std::cout << "\n>>> " << label << " <<<" << std::endl;
        std::cout << "Press [ENTER] to continue...\n" << std::endl;

        std::atomic<bool> keepPrinting{true};
        std::thread meterThread([&]() {
            while (keepPrinting) {
                float inLvl = callback.inputMeter.getLevel();
                float outLvl = callback.outputMeter.getLevel();

                std::cout << "\rMic Input: " << renderMeterBar(inLvl)
                          << " | Out: " << renderMeterBar(outLvl) << std::flush;

                std::this_thread::sleep_for(std::chrono::milliseconds(50));
            }
        });

        std::cin.get();
        keepPrinting = false;
        if (meterThread.joinable()) meterThread.join();
    };

    // Stage 1: Center Pan
    panner->setPanner(0.0f);
    runInteractiveStage("Stage 1: Center Pan (Equal Stereo)");

    // Stage 2: Hard Left
    panner->setPanner(-1.0f);
    runInteractiveStage("Stage 2: Hard Left Pan (-1.0f)");

    // Stage 3: Hard Right 
    panner->setPanner(1.0f);
    runInteractiveStage("Stage 3: Hard Right Pan (+1.0f)");

    // Stage 4: Mute Output
    gain->setGain(0.0f);
    runInteractiveStage("Stage 4: Muted (Gain set to 0.0f)");

    deviceManager.removeAudioCallback(&callback);
    levelsRunning = false;
    if (levelsThread.joinable())
        levelsThread.join();
    detectorRunning = false;
    if (detectorThread.joinable())
        detectorThread.join();
    wsServer.stop();
    std::cout << "\nEngine shut down cleanly." << std::endl;
    return 0;
}