// Prints the two keys of every word that comes in, for words.mjs.
#include "../src/words.hpp"
#include <iostream>
int main() { for (std::string w; std::getline(std::cin, w);) std::cout << aangan::Words::sound_of(w) << '\t' << aangan::Words::spelling_of(w) << '\n'; }
