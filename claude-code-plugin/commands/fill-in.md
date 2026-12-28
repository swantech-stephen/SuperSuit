---
description: Help fill in the window open in SuperSuit from the matter's documents, each value with its page
---
Call `supersuit_status`; if it isn't connected, say how to connect and stop.

Call `look_at_screen`. If no window is open, ask which one I want (or open it with `show_on_screen` if I named it: $ARGUMENTS) and look again.

For the empty boxes of the window on top, find what the matter's own documents and my notes say (`list_documents`, `find_in_documents`, `read_pages`, `search_notes`). Then call `suggest_for_boxes` once, with one suggestion per box you found something for: the box's label exactly as `look_at_screen` gave it, the value (a date as YYYY-MM-DD, an amount as a number, a list as one of its choices) and the page it came from.

Leave a box alone when nothing says. Don't guess, and don't type anything yourself: I press Use on the ones I want. Tell me in two or three lines what you offered, what you couldn't find, and anything two documents disagree about.
