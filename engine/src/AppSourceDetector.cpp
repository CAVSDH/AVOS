#define NOMINMAX
#include <windows.h>
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <wrl/client.h>
#include <juce_core/juce_core.h>
#include "AppSourceDetector.h"
#include <endpointvolume.h> // IAudioMeterInformation level meter for each app

using Microsoft::WRL::ComPtr; //calls Release()

static std::string exeNameForPid(DWORD pid) {
    HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!h) return {}; //app is alr closed
    wchar_t path [MAX_PATH];
    DWORD size = MAX_PATH;
    std::string name;
    if (QueryFullProcessImageNameW(h, 0, path, &size))
        name = juce::File(juce::String(path)).getFileName().toStdString();
    CloseHandle(h);
    return name;
}

static std::vector<AudioApp> collectApps() {
    std::vector<AudioApp> apps;

    ComPtr<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
    return apps;

    //every active output device, not just default (zoom might be ysing cable iinput
    ComPtr<IMMDeviceCollection> devices;
    if (FAILED(enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices)))
    return apps;

    UINT deviceCount = 0;
    devices->GetCount(&deviceCount);
    for (UINT d = 0; d < deviceCount; ++d) {
        ComPtr<IMMDevice> device;
        if (FAILED(devices->Item(d, &device))) continue;

        ComPtr<IAudioSessionManager2> manager;
        if (FAILED(device->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(manager.GetAddressOf()))))
            continue;

        ComPtr<IAudioSessionEnumerator> sessions;
        if (FAILED(manager->GetSessionEnumerator(&sessions))) continue;

        int sessionCount = 0;
        sessions->GetCount(&sessionCount);

        for (int s = 0; s < sessionCount; ++s) {
            ComPtr<IAudioSessionControl> control;
            if(FAILED(sessions->GetSession(s, &control))) continue;

            AudioSessionState state;
            if (FAILED(control->GetState(&state)) || state == AudioSessionStateExpired) continue;

            ComPtr<IAudioSessionControl2> control2;
            if (FAILED(control.As(&control2))) continue;
            if (control2->IsSystemSoundsSession() == S_OK) continue; //suppresses make the windows notif sound lol

            DWORD pid = 0;
            control2->GetProcessId(&pid);
            if (pid == GetCurrentProcessId()) continue; //skip AVOS's id 
            std::string exe = exeNameForPid(pid);
            if (exe.empty()) continue;

            //"Active" only means that the stream is open (paused Chrome stays open)
            //Ask session level meter whether the app is actually making sound
            float peak = 0.0f;
            ComPtr<IAudioMeterInformation> meter;
            if (SUCCEEDED(control.As(&meter)))
                meter->GetPeakValue(&peak); //0.0 = silent, 1.0 = full scale
            
            bool playing = (state == AudioSessionStateActive) && (peak > 0.001f); //above ~-60dB
            apps.push_back({ exe, pid, playing, peak });
        }
    }
    return apps;
}

std::vector<AudioApp> listAudioApps() {
    //windows audio APIs need COM set up on this thread
    HRESULT init = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    std::vector<AudioApp> apps = collectApps(); //a;; comptrs released inside here

    if (SUCCEEDED(init)) CoUninitialize(); //only undo what i did
    return apps;
}

//windows ID for a device's display name (PKEY_Device_FriendlyName)
static const PROPERTYKEY kFriendlyName =
    { { 0xa45c254e, 0xdf1c, 0x4efd, { 0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0 } }, 14 };

static std::vector<AudioDevice> collectDevices() {
    std::vector<AudioDevice> result;

    ComPtr<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
        return result;

    //eAll = inputs and outputs
    ComPtr<IMMDeviceCollection> devices;
    if (FAILED(enumerator->EnumAudioEndpoints(eAll, DEVICE_STATE_ACTIVE, &devices)))
        return result;
    
    UINT count = 0;
    devices->GetCount(&count);
    for (UINT i = 0; i < count; ++i) {
        ComPtr<IMMDevice> device;
        if (FAILED(devices->Item(i, &device))) continue;

        //is it an input (eCapture) or ouput (eRender)?
        ComPtr<IMMEndpoint> endpoint;
        EDataFlow flow = eRender;
        if (FAILED(device.As(&endpoint)) || FAILED(endpoint->GetDataFlow(&flow))) continue;

        //Its display name
        ComPtr<IPropertyStore> props;
        if (FAILED(device->OpenPropertyStore(STGM_READ, &props))) continue;
        PROPVARIANT value;
        PropVariantInit(&value);
        std::string name;
        if (SUCCEEDED(props->GetValue(kFriendlyName, &value)) && value.vt == VT_LPWSTR)
            name = juce::String(value.pwszVal).toStdString();
        PropVariantClear(&value);
        if (name.empty()) continue;

        //devices own level meter
        float peak = 0.0f;
        ComPtr<IAudioMeterInformation> meter;
        if (SUCCEEDED(device->Activate(__uuidof(IAudioMeterInformation), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(meter.GetAddressOf()))))
            meter->GetPeakValue(&peak);
        result.push_back({ name, flow == eCapture, peak });
    }
    return result;
}

std::vector<AudioDevice> listAudioDevices() {
    HRESULT init = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    std::vector<AudioDevice> result = collectDevices();
    if (SUCCEEDED(init)) CoUninitialize();
    return result;
}

// volume controls
//starts COM when created, stops it when the function ends
struct ComScope {
    HRESULT hr;
    ComScope() { hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED); }
    ~ComScope() { if (SUCCEEDED(hr)) CoUninitialize(); }
};

bool setAppVolume(const std::string& exe, float volume)
{
    ComScope com;
    volume = juce::jlimit(0.0f, 1.0f, volume);
    bool changedAny = false;

    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
        return false;

    Microsoft::WRL::ComPtr<IMMDeviceCollection> devices;
    if (FAILED(enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices)))
        return false;

    UINT deviceCount = 0;
    devices->GetCount(&deviceCount);

    for (UINT d = 0; d < deviceCount; ++d)
    {
        Microsoft::WRL::ComPtr<IMMDevice> device;
        if (FAILED(devices->Item(d, &device))) continue;

        Microsoft::WRL::ComPtr<IAudioSessionManager2> manager;
        if (FAILED(device->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, (void**)&manager))) continue;

        Microsoft::WRL::ComPtr<IAudioSessionEnumerator> sessions;
        if (FAILED(manager->GetSessionEnumerator(&sessions))) continue;

        int sessionCount = 0;
        sessions->GetCount(&sessionCount);

        for (int s = 0; s < sessionCount; ++s)
        {
            Microsoft::WRL::ComPtr<IAudioSessionControl> control;
            if (FAILED(sessions->GetSession(s, &control))) continue;

            Microsoft::WRL::ComPtr<IAudioSessionControl2> control2;
            if (FAILED(control.As(&control2))) continue;

            bool isSystem = (control2->IsSystemSoundsSession() == S_OK);
            bool matches = false;
            if (exe == "system")
            {
                matches = isSystem;
            }
            else if (!isSystem)
            {
                DWORD pid = 0;
                control2->GetProcessId(&pid);
                matches = (exeNameForPid(pid) == exe);
            }
            if (!matches) continue;

            //per app knob from windows' volume mixer
            Microsoft::WRL::ComPtr<ISimpleAudioVolume> appVolume;
            if(FAILED(control.As(&appVolume))) continue;

            if(SUCCEEDED(appVolume->SetMasterVolume(volume, nullptr)))
                changedAny = true;
        }
    }
    return changedAny;
}

bool setDeviceVolume(const std::string& name, bool isInput, float volume)
{
    ComScope com;
    volume = juce::jlimit(0.0f, 1.0f, volume);
    
    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
        return false;

    Microsoft::WRL::ComPtr<IMMDeviceCollection> devices;
     if (FAILED(enumerator->EnumAudioEndpoints(isInput ? eCapture : eRender, DEVICE_STATE_ACTIVE, &devices)))
        return false;

        UINT count = 0;
        devices->GetCount(&count);

        for (UINT i = 0; i < count; ++i)
        {
            Microsoft::WRL::ComPtr<IMMDevice> device;
            if (FAILED(devices->Item(i, &device))) continue;

            Microsoft::WRL::ComPtr<IPropertyStore> props;
            if (FAILED(device->OpenPropertyStore(STGM_READ, &props))) continue;

            PROPVARIANT pv;
            PropVariantInit(&pv);
            std::string deviceName;
            if (SUCCEEDED(props->GetValue(kFriendlyName, &pv)) && pv.vt == VT_LPWSTR)
                deviceName = juce::String(pv.pwszVal).toStdString();
            PropVariantClear(&pv);

            if (deviceName != name) continue;

            Microsoft::WRL::ComPtr<IAudioEndpointVolume> endpointVolume;
            if (FAILED(device->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, (void**)&endpointVolume))) continue;
            
            return SUCCEEDED(endpointVolume->SetMasterVolumeLevelScalar(volume, nullptr));
        }
        return false;
}

bool setMasterVolume(float volume)
{
    ComScope com;
    volume = juce::jlimit(0.0f, 1.0f, volume);

    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> enumerator;
        if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
            return false;

    //master = whatever windows is currently playing through
    Microsoft::WRL::ComPtr<IMMDevice> device;
    if (FAILED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &device)))
        return false;

    Microsoft::WRL::ComPtr<IAudioEndpointVolume> endpointVolume;
    if (FAILED(device->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, (void**)&endpointVolume)))
        return false;

    return SUCCEEDED(endpointVolume->SetMasterVolumeLevelScalar(volume, nullptr));
}

std::map<std::string, float> readVolumes()
{
    ComScope com;
    std::map<std::string, float> result;

    ComPtr<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))))
        return result;

        //master = vol of whatever windows is playing through
        ComPtr<IMMDevice> defaultDevice;
        if(SUCCEEDED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &defaultDevice)))
        {
            ComPtr<IAudioEndpointVolume> endpointVolume;
            if (SUCCEEDED(defaultDevice->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, (void**)&endpointVolume)))
            {
                float level = 0.0f;
                if (SUCCEEDED(endpointVolume->GetMasterVolumeLevelScalar(&level)))
                    result["master"] = level;
            }
        }

    //each app's volume and system sounds, from every output device
    ComPtr<IMMDeviceCollection> devices;
    if (FAILED(enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices)))
        return result;
    UINT deviceCount = 0;
    devices->GetCount(&deviceCount);

    for (UINT d = 0; d < deviceCount; ++d)
    {
        ComPtr<IMMDevice> device;
        if (FAILED(devices->Item(d, &device))) continue;

        ComPtr<IAudioSessionManager2> manager;
        if (FAILED(device->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, (void**)&manager))) continue;

        ComPtr<IAudioSessionEnumerator> sessions;
        if (FAILED(manager->GetSessionEnumerator(&sessions))) continue;

        int sessionCount = 0;
        sessions->GetCount(&sessionCount);

        for (int s = 0; s < sessionCount; ++s)
        {
            ComPtr<IAudioSessionControl> control;
            if (FAILED(sessions->GetSession(s, &control))) continue;

            ComPtr<IAudioSessionControl2> control2;
            if(FAILED(control.As(&control2))) continue;

            std::string key;
            if (control2->IsSystemSoundsSession() == S_OK)
            {
                key = "app:system";
            }
            else
            {
                DWORD pid = 0;
                control2->GetProcessId(&pid);
                if (pid == GetCurrentProcessId()) continue; //skip AVOS
                std::string exe = exeNameForPid(pid);
                if (exe.empty()) continue;
                key = "app:" + exe;
            }

            ComPtr<ISimpleAudioVolume> appVolume;
            if (FAILED(control.As(&appVolume))) continue;

            float level = 1.0f;
            if (SUCCEEDED(appVolume->GetMasterVolume(&level)))
                result.emplace(key, level); //keep the first one found
        }
    }
    return result;
}