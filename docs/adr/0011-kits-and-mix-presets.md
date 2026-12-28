# 0011: Kits and mix presets are named, stored with the beat, and never changed

Status: accepted, 2026-12-28

## Context

Until now one kit was fixed when the worker started, and the model version covered it. Now a person chooses the kit,
and beats with trap drums get a mix preset, so that the darbuka and the kick leave room for each other. Earlier beats must
sound as before.

## Decision

- `sound/catalog.yaml` lists the kits, the presets, the default kit and the default preset. The backend and the worker
  read it, and the web app asks the backend. There is no second place for a default.
- An id never changes its sound. A changed preset is a new entry with a new number (`trap-v3-2`), a changed kit has a new id.
- The backend chooses kit and preset when the job is created and stores both. They are part of the message, of
  beat.json and of every edit. beat.json also contains the values of the preset, so the preview needs no other file.
- The model version now covers rules, weights and templates. The sound is covered by the kit and the preset of the
  job. So `rule-v1` stays, and beats made before this change can still be edited.
- Jobs from before have the kit `synth-basic` and no preset. This kit is no longer offered for new beats.
- A preset is used only if the usul has a trap layer, the kit allows presets, and a trap stroke is audible. 9/8 beats and
  the kit `synth-metal` never have one.
- The sound controls of the edit view start at zero and are added to the preset.

## Trade-offs

- Changing the default preset does not change stored beats. They keep the id they were made with.
- Old entries stay in the catalog as long as beats use them.
- Muting every trap stroke switches the preset off, so the darbuka sounds as in a beat without trap drums.
- The trap drums of `synth-basic` are part of the recorded kits. Changing them would change every kit, so they need a new id
  too.
