# Wisp's components are its own, on Base UI

Every component a screen uses is written and styled in this repository (`apps/web/src/components/core`), and Base UI supplies only what a browser doesn't: where focus goes, what closes a layer, keyboard movement and positioning. Wisp doesn't start from a component kit, whether installed as a package or copied in as source files.

A kit brings its own look and its own idea of a phone screen. Wisp has one set of named design values, and most of its people use it with a thumb: what is a sheet on a phone is a panel or popover on a desktop, with the same content and the same unfinished input. With copied kit files each screen corrected the kit's sizes, colours and phone behaviour at the place of use, so the same control came out different from one screen to the next. A component Wisp owns takes its values from the design and is right everywhere at once, and the catalogue page and its expected measurements show when one drifts.

Base UI has no styling to undo, and its drawer, popover, menu and dialog share one model for focus and dismissal, so layers that open over each other behave alike. Writing that behaviour by hand was the other choice. It is the part that is hard to get right across browsers and screen readers, and nothing about it is particular to Wisp.

The cost is that Wisp designs, tests and maintains every state of every component, and that a new kind of control takes longer to add than copying one. A change in Base UI can reach any layer in the app; keeping its imports inside `apps/web/src/components/core`, which lint checks, limits that to one folder. Until every screen is rebuilt, the older parts in `apps/web/src/components/ui` ship beside the new ones, so people download both.
