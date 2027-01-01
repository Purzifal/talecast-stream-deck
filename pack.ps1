# Checks the plugin and packs it into one file: com.talecast.deck.streamDeckPlugin
# Needs Elgato's own tool, once: npm install -g @elgato/cli
$ErrorActionPreference = 'Stop'
$plugin = Join-Path $PSScriptRoot 'com.talecast.deck.sdPlugin'
Copy-Item (Join-Path $PSScriptRoot 'LICENSE') (Join-Path $plugin 'LICENSE.txt') # it goes with every copy
streamdeck validate $plugin
if ($LASTEXITCODE) { exit 1 }
streamdeck pack $plugin --output $PSScriptRoot --force
exit $LASTEXITCODE
