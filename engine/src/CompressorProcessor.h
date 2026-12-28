#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_dsp/juce_dsp.h>
#include <atomic>

class CompressorProcessor : public juce::AudioProcessor {
public:
    explicit CompressorProcessor(int numChannels = 1)
        :juce::AudioProcessor(makeBusLayout(numChannels)) {}

    void prepareToPlay(double sampleRate, int samplesPerBlock) override {
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = sampleRate;
        spec.maximumBlockSize = (juce::uint32) samplesPerBlock;
        spec.numChannels = (juce::uint32) juce::jmax(1, getTotalNumOutputChannels());

        compressor.prepare(spec);
        compressor.setAttack(10.0f); // how fast it starts turning down
        compressor.setRelease(100.0f); // how fast it lets go
    }
    void releaseResources() override { compressor.reset(); }

    void processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer&) override {
        //slider values arrive on the WebSocket thread; apply them here on the audio thread
        compressor.setThreshold(thresholdDb.load());
        compressor.setRatio(ratio.load());

        juce::dsp::AudioBlock<float> block(buffer);
        juce::dsp::ProcessContextReplacing<float> context(block);
        compressor.process(context);
    }

    void setThresholdDb(float db) { thresholdDb = db; }
    void setRatio(float r) { ratio = juce::jmax(1.0f, r); } //below 1:1 invalid

    const juce::String getName() const override { return "Compressor"; }
    double getTailLengthSeconds() const override { return 0.0; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    juce::AudioProcessorEditor* createEditor() override { return nullptr;}
    bool hasEditor() const override { return false; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return {}; }
    void changeProgramName(int, const juce::String&) override {}
    void getStateInformation(juce::MemoryBlock&) override {}
    void setStateInformation(const void*, int) override {}
    
private:
    static juce::AudioProcessor::BusesProperties makeBusLayout(int numChannels) {
        return juce::AudioProcessor::BusesProperties().withInput("Input", juce::AudioChannelSet::canonicalChannelSet(numChannels), true).withOutput("Output", juce::AudioChannelSet::canonicalChannelSet(numChannels), true);
    }

    juce::dsp::Compressor<float> compressor;
    std::atomic<float> thresholdDb { -20.0f }; //default -20 dB
    std::atomic<float> ratio { 4.0f }; //default 4:1
};