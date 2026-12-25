# Audio and Voice Mixer

[Guide](README.md) · [Deutsch](../de/audio-and-voice-mixer.md)

## Learn a part

Open **Pieces**, choose a title and look under **Playbacks**. **My voice** narrows traditional recordings to suitable tracks. **All voices** can reveal other parts. A reference recording is a listening example. A full mix cannot be split into separate voices here.

In **Voice Mixer**, select the **Practice set** and check **My Voice**. The newest available set normally comes first. A passage can open a different set. Choirspace selects your ensemble voice only if a matching voice track exists. Otherwise choose a voice yourself. Start at low volume.

![Example mixer for an alto](../../images/voices-en.png)

| Preset | Your voice | Other voices | Accompaniment |
| --- | --- | --- | --- |
| Learn My Voice (initial) | 100% | 45% | 72% |
| Ensemble Practice | 85% | 62% | 72% |
| My Voice Only | 100% | 0% | 0% |
| All Voices | 70% | 70% | 68% |

These are slider levels, not perceived loudness. With no match, **My Voice Only** can silence everything. Adjust or mute individual tracks. Changing sets resets the mix. Changing voices after custom adjustments returns to **Learn My Voice**. This affects the current player, not your membership or anyone else’s mix.

## Repeat the entrance

Use **Tempo** to slow down. Try 75%, then 90%, then 100%. For a quick time loop mark the start and end during playback. Bar navigation needs a timing map for that recording or set. Verify repeated bars by ear. A task may already supply a range and starting speed.

If sound fails, tap **Play** again, check the selected output and try normal speed. The mixer loads multiple tracks into memory and starts them on one timeline. Large sets, interruptions and unavailable pitch-preserving playback can stop it. Try one traditional track. [Test offline](offline-mode.md) before leaving Wi-Fi.

## Prepare tracks for singers

1. Export separate tracks from exactly the same start through the same end. Keep leading silence. For example, use `Soprano.mp3`, `Alto.mp3` and `Piano.mp3`. Use the configured group names and include divisions such as Alto 2.
2. In the piece editor choose **Bulk import playbacks**, the correct ensemble and **Separate tracks for a voice mixer**. For individual recordings already mixed with accompaniment use **Traditional practice playbacks**.
3. Choose 1–32 audio files (MP3, WAV, M4A, AAC or OGG), each up to 50 MiB. The site may have a lower limit. Check every filename suggestion. The app compares words, abbreviations and numbers with group names and short names. Ambiguous names can have no match. It does not listen to identify singers.
4. Assign at least one voice track. A mixer can have one separate accompaniment. Traditional sets accept voice tracks only. **All mixer tracks are shared with the selected ensemble.** For mixer import, the duration difference must be within the greater of 0.25 seconds or 0.1% of the longest track. Matching durations cannot detect a late entrance.
5. For bar loops choose **Add a Measure Map** or reuse a matching map. Simple bar/time rows use seconds and an END row for the final boundary. In bulk import the preselected **NotePerformer playback** adds one second to detailed plugin timestamps only. Clear it for unshifted plugin timings. You can also record timings by tapping along in the map editor.
6. Review, choose **Import playbacks**, then listen at the beginning, a middle entrance and the end as a singer. Check the loop as well.

## Make a bar map without a score editor

Open **Admin → Choirspace plugins → Open downloads**. Under **Create a measure map** select a local recording. Play it and tap **Mark bar** at each downbeat. Before a repeat, change **Next bar** to the number you return to. Use **Undo last mark** for a slip. Choose **Download CSV** before changing files. The recorder keeps audio on this device. Import the timings with the matching playback separately.

The same page offers Sibelius and MuseScore tools. The Sibelius voice-with-piano export treats the last two staves as piano. On completion it clears solos and unmutes all staves. Note any settings you want to restore first.

## Replace a recording

Under **Files → Exchange playback file**, keep the original before you replace audio. The title and audience stay. The old bar map becomes inactive, linked time ranges are cleared and affected mixer sets stop playing. Import timings for the new recording and a newly checked mixer set. Test the loops, then ask singers to refresh online. [Concert recordings](concerts-and-recordings.md) are separate.
