#pragma once
#include <string>
#include <vector>

struct AudioApp {
    std::string exe;
    unsigned long pid; //process id
    bool active; // true means playing sound
};

std::vector<AudioApp> listAudioApps(); //lists apps that have audio sessions on any output device