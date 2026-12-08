#pragma once
#include <string>
#include <vector>

struct AudioApp {
    std::string exe;
    unsigned long pid; //process id
    bool active; // true means playing sound
};

std::vector<AudioApp> listAudioApps(); //lists apps that have audio sessions on any output device

struct AudioDevice {
    std::string name; //"microphone array (realtek(r) audio)"
    bool isInput; //true = mic, false = speaker/headphones
};

//lists active audio devices like mic and speakers
std::vector<AudioDevice> listAudioDevices();