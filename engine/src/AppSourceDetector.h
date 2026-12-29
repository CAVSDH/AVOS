#pragma once
#include <string>
#include <vector>
#include <map>

struct AudioApp {
    std::string exe;
    unsigned long pid; //process id
    bool active; // true means playing sound
    float peak; //current loudness, 0.0 (silent) to 1.0 (max)
};

std::vector<AudioApp> listAudioApps(); //lists apps that have audio sessions on any output device

struct AudioDevice {
    std::string name; //"microphone array (realtek(r) audio)"
    bool isInput; //true = mic, false = speaker/headphones
    float peak;
};

//lists active audio devices like mic and speakers
std::vector<AudioDevice> listAudioDevices();

//volume controls volume: 0.0 = silent, 1.0 = full
//each returns true if it found something and changed it
bool setAppVolume(const std::string&exe, float volume); //exe "system" = system sounds
bool setDeviceVolume(const std::string& name, bool isInput, float volume);
bool setMasterVolume(float volume);

//reads the current volumes from windows (0.0-1.0)
//keys: "master", "app:system", "app:<exe>" for each app
std::map<std::string, float> readVolumes();
