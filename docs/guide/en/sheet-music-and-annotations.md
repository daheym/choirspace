# Scores and markings

[Guide](README.md) · [Deutsch](../de/sheet-music-and-annotations.md)

## Mark a PDF

Open a piece’s PDF or a Learning PDF. Select the right file and page. Use **Navigate** to move around, **Pen** for a breath mark or **Highlight** for an entrance. **Delete mark**, **Undo** and **Redo** act on the layer being edited. Several quick strokes can form one mark. Undo history is for this editing session.

| Layer | Who can see it | Who edits |
| --- | --- | --- |
| **My annotations** | You, on the same account with access to that PDF | You |
| **Shared annotations** | People with access to the same annotated material who show this layer | Owners and choir admins |

Personal markings start visible and shared markings hidden. Use **Annotation layers → Visible** to show the conductor’s bowing or breathing marks. Editors must also check **Editing**. Switching to shared editing makes that layer visible. Hiding a layer does not erase it. A shared mark follows the file, so consider other ensembles using it. Guest concert views do not provide the member editor.

## Save and recover

Changes save online as you draw. They sit over the PDF. They do not change the original. Wait for saving to finish, then reopen the same file on another device. Enable the right layer there too. A saved offline piece can show its last downloaded markings read-only.

Watch for the warning **A change has not been saved yet.** Keep the page open, reconnect and choose **Try again**. A failed operation holds up later ones. Leaving or clearing site data can lose pending strokes. Coordinate shared edits one editor at a time. There is no live merge screen. Check the saved result after reopening.

## Changing editions

Upload a revised piece PDF as a separate file with a clear title. Check pages and audiences before withdrawing the old one. Markings do not transfer by title or filename. **Deleting the old file also deletes its personal and shared markings.** Preserve any needed instructions first.

For a Learning PDF, markings belong to the resource. Replacing the document in that entry can leave old marks in the wrong places. Make a separate entry for a different layout. Deleting the resource removes its markings.

## MusicXML

MusicXML can display notation or generate playback. It does not have the PDF drawing tools. In **Admin → Pieces → Files**, the upload offers **Show as inline sheet music** and **Enable generated playback**, both initially selected. **Score-following player** is a separate choice combining notation and playback.

- For generated playback prefer an uncompressed MusicXML export. The file picker also accepts .mxl, but acceptance does not establish playability. Analysis checks include 2 MiB, 32 parts and 512 measures per part. The notation viewer can apply tighter limits of 16 parts and 256 measures per part. Split long works into movements if needed.
- The piece upload form suggests 100 beats per minute. Set the minimum, starting and maximum tempo within 40–200 beats per minute. These numbers differ from the percentage used for recorded homework.
- Review **MusicXML score**, use **Re-analyze** if needed, map the detected parts to the correct voices and test repeats, tempo and position against the written music. Replacing MusicXML clears prior analysis and mappings and starts analysis again. Recheck the parts.
- An operator can disable playback or following, or restrict following to administrator preview. A director’s preview may differ from a singer’s screen. Offer a PDF and [recorded playback](audio-and-voice-mixer.md) for difficult exports.
