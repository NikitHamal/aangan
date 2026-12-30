cmake_minimum_required(VERSION 3.18)
project(aangan_core C CXX ASM)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(aangan_core STATIC
  src/core.cpp src/voice.cpp src/ear.cpp src/eye.cpp src/keys.cpp src/translate.cpp src/paper.cpp src/ending.cpp src/mind.cpp src/scripts.S
  third_party/quickjs/quickjs.c third_party/quickjs/libregexp.c third_party/quickjs/libunicode.c
  third_party/quickjs/cutils.c third_party/quickjs/libbf.c)
target_include_directories(aangan_core PUBLIC include PRIVATE src third_party third_party/quickjs ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(aangan_core PRIVATE -O3 -fvisibility=hidden -ffunction-sections -fdata-sections -w)
target_compile_definitions(aangan_core PRIVATE _GNU_SOURCE NDEBUG)
set_property(SOURCE src/scripts.S PROPERTY OBJECT_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/js/voice.js;${CMAKE_CURRENT_SOURCE_DIR}/js/ear.js;${CMAKE_CURRENT_SOURCE_DIR}/js/keys.js;${CMAKE_CURRENT_SOURCE_DIR}/js/host.js;${CMAKE_CURRENT_SOURCE_DIR}/js/mind.js;${CMAKE_CURRENT_SOURCE_DIR}/js/page.js;${CMAKE_CURRENT_SOURCE_DIR}/js/article.js;${CMAKE_CURRENT_SOURCE_DIR}/js/online.js;${CMAKE_CURRENT_SOURCE_DIR}/js/meaning.js;${CMAKE_CURRENT_SOURCE_DIR}/js/phrase.js;${CMAKE_CURRENT_SOURCE_DIR}/js/teacher.js;${CMAKE_CURRENT_SOURCE_DIR}/js/board.js;${CMAKE_CURRENT_SOURCE_DIR}/js/avatar.js;${CMAKE_CURRENT_SOURCE_DIR}/js/draw.js;${CMAKE_CURRENT_SOURCE_DIR}/js/chalk.js;${CMAKE_CURRENT_SOURCE_DIR}/js/hand.js;${CMAKE_CURRENT_SOURCE_DIR}/js/pictures.js;${CMAKE_CURRENT_SOURCE_DIR}/js/how.js;${CMAKE_CURRENT_SOURCE_DIR}/third_party/board/rough.js;${CMAKE_CURRENT_SOURCE_DIR}/third_party/board/dagre.js;${CMAKE_CURRENT_SOURCE_DIR}/third_party/board/freehand.js")
set_property(TARGET aangan_core PROPERTY POSITION_INDEPENDENT_CODE ON)
find_package(Threads REQUIRED)
target_link_libraries(aangan_core PUBLIC Threads::Threads)

option(AANGAN_CLI "Build the terminal test program" OFF)
if(AANGAN_CLI)
  add_executable(aangan-core tests/core_cli.cpp)
  target_link_libraries(aangan-core aangan_core m)
  add_executable(aangan-words tests/words.cpp)
  add_executable(aangan-ending tests/ending.cpp)
  target_link_libraries(aangan-ending aangan_core)
endif()
