# Portfolio

Live at https://annieshorya.github.io

A scroll-driven race track. Blender builds the track, the car and the camera motion; three.js plays them back.

- `blender/build_track.py`: generates everything and exports `assets/track.glb.gz`, `stops.json` and `lap.json`. Change the track, bends or stop positions here.
- `index.html`: all the words. `style.css`: the look.
- `js/scene.js`: lights, reflections, playback. `js/main.js`: scroll, nav, boards, mail form.
- `js/pits.js`: what each pit stop screen shows. Images and video are in `media/`.
- `js/lap.js`: the playable lap and its skill list. `js/sound.js`: the synth music and the car's quiet glide.
- `js/bot.js`: the facts "Ask about me" can answer from. Add an entry to teach it something.

Preview: `python -m http.server 4173`, then open http://localhost:4173

Rebuild the track: `blender --background --factory-startup --python blender/build_track.py`

three.js and the fonts load from public CDNs, so the page needs an internet connection.
