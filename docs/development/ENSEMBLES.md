# Ensembles, practice and rehearsals

One installation has one choir. A user has at most one choir membership. Owners and administrators manage its ensembles. An ensemble membership can link the singer to a voice group in that same ensemble. The group has no authority in another ensemble. Invitations store intended assignments until acceptance. Removing an assignment changes subsequent online access. Consider separately any files already saved to a device.

## Repertoire access and deletion

A published piece, including Archived, needs an active ensemble association for ordinary member access. Keep the link active to share historical material. A retired link records history only. Apply this boundary in the catalogue, practice, participant helpers, file and Storage reads, and offline selection. Guest score permission has separate concert and voice checks. Deleting a piece cascades to its ensemble links. Programme references and recordings must be reviewed first. A recording must never silently lose its linked-piece restriction.

## Practice

An assignment belongs to one ensemble. Its piece and rehearsal must belong to that ensemble. Assignments may target all participants or selected voice groups. A difficult passage can have distinct audiences for different ensembles. The editor checks that the assignment audience may see its passage. Completion belongs to the individual member. The member view and offline snapshot filter assignments using their due time and completion state.

Read completion from `practice_assignment_completions`. Its key is the membership user ID and assignment ID. The existing completion action records the first explicit timestamp through the authorized activity writer. An activity purge leaves the mark intact. Removing a membership or deleting an assignment removes the mark. Direct client writes are denied. Reads are scoped to active members’ own marks or choir managers, and application reads join the visible assignments for the selected ensemble. Keep the recent opening count separate.

Learning resources are shared across the choir, subject to visibility and membership checks. They have no ensemble assignment. Check the rights and intended readers of each resource before making it visible.

## Guided Rehearsal Wrap-up

Choose a rehearsal, review the pieces worked on, record observations, assign work and check the summary before saving. Put sensitive leadership reflections in the private notes field. Members can see published rehearsal notes and their assigned work. A private note stays with authorized rehearsal managers.

`rehearsals.ensemble_id` identifies a single ensemble. A save can link difficult passages through `rehearsal_practice_sections` and create `practice_assignments` with the rehearsal as their source. The database checks the manager, piece, audience and voice group before committing. A rejected write leaves the previous summary intact. Review assignments before publishing changes to avoid sending material to the wrong sections.

The editor retains existing task IDs, including inactive tasks. It sends a rehearsal timestamp, a map of task timestamps and the exact IDs confirmed for deletion. The details function locks the rehearsal and tasks before comparing versions. A stale save must reload. Unchanged tasks skip audience and range rewrites. A task missing from an older client’s payload survives. Generated passages still have separate cleanup rules. Review the removal list before confirming. For a fresh round of work, create a new assignment.
