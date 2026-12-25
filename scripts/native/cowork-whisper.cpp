#include <whisper.h>
#include <ggml-backend.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <string>
#include <thread>
#include <vector>

// Apple Silicon dev helper. stdin: uint32 LE sample count + mono 16 kHz float32 PCM.
// stdout: uint32 LE byte length + UTF-8. First packet is an empty ready receipt.
// Any unusable frame or inference failure exits; stdout never carries logs.
static bool write_packet(const std::string &text) {
    if (text.size() > 8192) return false;
    const auto n = static_cast<uint32_t>(text.size());
    const std::array<unsigned char, 4> header = {
        static_cast<unsigned char>(n), static_cast<unsigned char>(n >> 8),
        static_cast<unsigned char>(n >> 16), static_cast<unsigned char>(n >> 24),
    };
    return std::fwrite(header.data(), 1, header.size(), stdout) == header.size() &&
           std::fwrite(text.data(), 1, text.size(), stdout) == text.size() && std::fflush(stdout) == 0;
}

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    // Homebrew's GGML uses dynamic backends. Load the Apple Silicon baseline
    // explicitly (not every plugin; that would initialize Metal at startup).
    if (!ggml_backend_load("/opt/homebrew/opt/ggml/libexec/libggml-cpu-apple_m1.so")) return 2;
    auto config = whisper_context_default_params();
    // Use CPU for the pilot; avoid cold Metal initialization and
    // competing with browser rendering. The context remains alive across clips.
    config.use_gpu = false;
    std::unique_ptr<whisper_context, decltype(&whisper_free)> model(
        whisper_init_from_file_with_params(argv[1], config), &whisper_free);
    if (!model || !write_packet("")) return 2;

    auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.language = "en";
    params.n_threads = static_cast<int>(std::clamp(std::thread::hardware_concurrency(), 1u, 4u));
    params.no_context = true;
    params.no_timestamps = true;
    params.print_progress = false;
    params.print_realtime = false;
    params.print_timestamps = false;
    params.print_special = false;
    params.suppress_nst = true;
    params.temperature_inc = 0;

    for (;;) {
        std::array<unsigned char, 4> header{};
        const auto read = std::fread(header.data(), 1, header.size(), stdin);
        if (!read && std::feof(stdin)) return 0;
        if (read != header.size()) return 3;
        const uint32_t n = header[0] | (uint32_t(header[1]) << 8) |
                           (uint32_t(header[2]) << 16) | (uint32_t(header[3]) << 24);
        if (n == 0 || n > 13 * WHISPER_SAMPLE_RATE) return 3;
        std::vector<float> pcm(n);
        if (std::fread(pcm.data(), sizeof(float), n, stdin) != n) return 3;
        for (float &sample : pcm) {
            if (!std::isfinite(sample)) return 3;
            sample = std::clamp(sample, -1.0f, 1.0f);
        }
        if (whisper_full(model.get(), params, pcm.data(), static_cast<int>(n)) != 0) return 4;
        std::string text;
        for (int i = 0; i < whisper_full_n_segments(model.get()); ++i) {
            text += whisper_full_get_segment_text(model.get(), i);
            if (text.size() > 8192) return 4;
        }
        if (!write_packet(text)) return 5;
    }
}
