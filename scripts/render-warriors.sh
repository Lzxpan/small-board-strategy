#!/bin/sh
# Build the miniature atlas and the lighter, always-visible board portraits.
set -eu
out=$(mktemp -d)
echo "Intermediate pose frames: $out"
export SAMPLES=${SAMPLES:-44}
for side in white black; do
  for role in general shield spear; do
    blender -b --python-exit-code 1 -t 4 -P scripts/sculpt-warriors.py -- "$out/$side" "$role" "$side"
    ffmpeg -y -loglevel error -framerate 24 -i "$out/$side/$role-%02d.png" \
      -vf 'format=rgba,tile=5x6:padding=0:margin=0:color=black@0' \
      -frames:v 1 -c:v libwebp -quality 89 "assets/warriors/$side-$role.webp"
    ffmpeg -y -loglevel error -i "$out/$side/$role-00.png" \
      -vf 'crop=242:248:52:4,scale=160:-1' -c:v libwebp -quality 92 "assets/warriors/$side-$role-idle.webp"
  done
done
