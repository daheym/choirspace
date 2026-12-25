# MP3 voice mixer regression fixtures

`voice-mixer-440hz.mp3` and `voice-mixer-660hz.mp3` are generated sine waves. Each contains 12 seconds of mono audio at 44.1 kHz,
encoded by libmp3lame at 32 kbit/s. They cover MP3 decoding in the existing
offline MP3 stem transport, separately from MusicXML synthesis.

To regenerate them use FFmpeg. Running the tests needs only the supplied files.

```powershell
ffmpeg -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=12" -ac 1 -codec:a libmp3lame -b:a 32k -map_metadata -1 -fflags +bitexact -flags:a +bitexact scripts/fixtures/voice-mixer-440hz.mp3
ffmpeg -f lavfi -i "sine=frequency=660:sample_rate=44100:duration=12" -ac 1 -codec:a libmp3lame -b:a 32k -map_metadata -1 -fflags +bitexact -flags:a +bitexact scripts/fixtures/voice-mixer-660hz.mp3
```

Run `pnpm test:voice-mixer:browser`. The local-only fixture embeds these bytes in
its test bundle, then disables networking before Play. Production code receives
`encodedAudio` exactly as it does after decrypting saved MP3s. The test uses the
real SoundTouch loader and measures the output stream assigned to the media
element. It does not test encrypted storage itself or prove iPhone speaker
audibility. Check storage in the offline suite and test speakers on physical devices.
