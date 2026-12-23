# Runsheet #307: Undo and Redo in the Timeline (proposal R1, awaiting a stamp)

What a person sees: the Undo and Redo buttons Bulk edit already has (stamped in #351) also lead the Timeline's bar. Same buttons, size, place and colours, in Green and Classic. Nothing else moves.

- A1. Planners with editing on see them. Viewers, reading a running service, Compare and the reordering bar (it has its own Undo) do not.
- A2. One history for the visit, up to 50 steps, shared by Timeline and Bulk edit. Switching views keeps it.
- A3. Steps: activity fields typed in the editor, song, people, add, duplicate, delete, move up or down, and the moves of Reorder once Done is pressed.
- A4. Cmd or Ctrl+Z undoes, Shift+Cmd or Ctrl+Z and Cmd or Ctrl+Y redo. While typing in a field, the keys take back that field's own typing first, as in any text box.
- A5. A value someone else changed since is never written over: the step is skipped and the toast says so.
- A6. A deleted activity's 10-second toast with Undo stays, and uses the same history, so it can never bring back two copies.
- A7. On a phone with three or more compare toggles, Undo and Redo keep their full size and the row scrolls sideways (today Bulk edit cuts Redo off there; fixed with this).
- Not included: key roles and preacher notes (key roles keep their own Undo), start time and column layout (V3 has neither editor yet, #309).

Files: timeline-<look>-<width>.png (Undo on after a real edit), toggles-<look>-<width>.png (with three compare toggles), looks green and classic, widths 360, 390, 820, 1440. mock.patch is the mock, not the build.
