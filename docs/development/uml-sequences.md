# Model a lab reservation

This development preview extends DIAG-011 and DIAG-012. The four examples describe the same school lab from different viewpoints. Choose **File → Import → Diagram from text…**, choose a local file, review the preview and create a project. No service is contacted. Save a full `.koxora` copy before exchanging a public view.

## Sequence

Open the [reservation sequence](../examples/lab-reservation.mmd). A teacher asks for a room, Booking checks availability, the calendar replies and Booking reserves the room asynchronously before confirming. The actor, participants, activation boxes and connectors are ordinary editable objects. Each message adds two short activations, two dashed lifeline segments and a horizontal arrow. These activations mark the sender and receiver of one event. They do not model execution duration.

1. With the source retained, choose **Editor → Mermaid** and replace “Room 12 is free” with “Room 14 is free”. Update the reservation message too. Check the two labels on the canvas and undo the change.
2. Keep the participant identifiers, declaration order, number of messages and sender and receiver for each message stable when editing the attached sequence. A reversed exchange would transfer the identity of an activation to someone else. Use a fresh import for structural changes. A manually altered drawing can also require a new import. Check the preview before applying changes.
3. Choose **File → Export → Diagram structure… → Mermaid**. Check the labels and arrow directions. Reopen the result offline. Studio derives this view from the visible native drawing and emits neutral names such as `P0`. It omits comments, original identifiers, exact positions and formatting. Moving an activation out of its column or breaking an attached lifeline can prevent export. Full project files can include retained source and comments.

The first line is `sequenceDiagram`. Use two to eight participants with short ASCII identifiers. Declare `actor T as Teacher` or `participant B as Booking` before the messages. An undeclared name first used in a message introduces a participant. Use one to 60 messages. Use `->>` or `-->>` for solid or dashed closed arrows and `-)` or `--)` for open arrows. Each message needs a plain label. Actor labels allow 12 UTF‑16 code units, participant names 22 and messages 48. Self-calls, activation directives, alternatives, loops, markup, links, directives and ambiguous reserved words are outside this subset. Messages spanning several participants can cross another lifeline. Check long labels at presentation scale.

## Three DOT views

| Example                                      | Native drawing                                                          | What to check                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [Activity](../examples/lab-activity.dot)     | Empty initial and final symbols, rounded actions and a decision diamond | Follow both the reservation and waiting-list paths to their common end.            |
| [Components](../examples/lab-components.dot) | Three components and two dashed dependencies                            | Move the service, edit a dependency label and check its attached arrow.            |
| [Use cases](../examples/lab-use-cases.dot)   | An actor, an association and two use cases                              | Check the association at the actor's arm and follow the dashed include dependency. |

Use **Editor → DOT** for compatible live label changes. Component symbols use `shape=component`. The custom `uml` attribute carries the roles `actor`, `usecase`, `action`, `component`, `initial` and `final`. Standard shape attributes give other DOT readers a fallback. Actor names fit on one line of at most 16 UTF‑16 code units. Initial and final markers require empty names. Unsupported role and shape pairs, self-edges and unsupported control characters are rejected. The exported rank direction is a hint inferred from the drawing. Other readers can lay it out differently. Inspect labels over vertical lines and crossings.

The importer handles a bounded directed graph. It does not simulate activities, enforce include or extend semantics, execute DOT or fetch resources. Use the [general diagram exchange limits](diagram-text.md) for all four examples.

## Related diagram workflows

A review of the English [official example files](https://github.com/Koxora-Development/koxora-marketplace/tree/1436b57/official/files) at Marketplace revision `1436b57` found the following native structures. These are separate candidates for later work.

| Workflow                  | Available today                                                                                                                                                         | Proposed acceptance check                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BPMN lanes (DIAG-005/006) | The service request has three horizontal lanes, six ordinary process symbols and five connections. [Select lane and steps](swimlanes.md) uses containment.              | Model a handoff between pools. Distinguish message flow across pools from sequence flow inside one pool. Validate both directions before offering BPMN exchange.                           |
| C4 views (DIAG-014)       | The service context has one page, four symbols and three edges. Page links can lead from a context diagram to a separate component view.                                | Rename the shop system in a linked context and container view. Preserve identity, page links and local annotations across undo and reload. A diagram title alone cannot identify a system. |
| Kanban (DIAG-009)         | Ten rounded rectangles, including the column headings, form a board. They have no stored card status or column references.                                              | Preview moving a card across columns, keep its order on reload and undo it with one command. Ask before assigning status to existing drawings.                                             |
| Mind maps (DIAG-001)      | Radial, tree and study starters have 7, 10 and 5 nodes with 6, 9 and 4 edges. They use ordinary shapes. [Hierarchy layout](hierarchy-layout.md) handles directed trees. | Preview balanced left and right branches in the existing layout menu. Preserve the root position, reject cycles and keep manual drawings on cancel. Keep the template workflow.            |
