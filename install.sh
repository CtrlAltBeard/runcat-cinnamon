#!/bin/sh
# Install the RunCat applet the usual Cinnamon Spices way: copy it into the
# user's Cinnamon applets directory. The target folder name must match the
# uuid in metadata.json.
UUID="runcat"
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST_DIR="$HOME/.local/share/cinnamon/applets"
DEST="$DEST_DIR/$UUID"

if [ "$SRC" = "$DEST" ]; then
    echo "Already installed at $DEST"
    exit 0
fi

mkdir -p "$DEST_DIR"
rm -rf "$DEST"
cp -r "$SRC" "$DEST"
chmod -R u+rwX,go+rX "$DEST"
rm -rf "$DEST/.git"

echo "Installed $UUID -> $DEST"
echo "Restart Cinnamon (X11: Alt+F2, then 'r'; Wayland: log out/in),"
echo "then enable the applet in Settings > Applets (or: cinnamon-settings applets)."
echo "To reinstall after changes: run this script again."
echo "To uninstall: rm -rf '$DEST' and remove the applet in Settings > Applets."
