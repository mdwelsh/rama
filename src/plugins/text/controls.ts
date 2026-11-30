export const controls = {
  "parameters": [
    {
      "id": "text-size",
      "name": "Font size",
      "pluginId": "text",
      "min": 10.0,
      "max": 120.0,
      "step": 1.0
    },
    {
      "id": "text-speed",
      "name": "Scan speed",
      "pluginId": "text",
      "min": 2.0,
      "max": 45.0,
      "step": 0.5
    },
    {
      "id": "text-jitter",
      "name": "Jitter / flicker",
      "pluginId": "text",
      "min": 0.0,
      "max": 1.0,
      "step": 0.02
    },
    {
      "id": "text-effect-amount",
      "name": "Effect intensity",
      "pluginId": "text",
      "min": 0.0,
      "max": 1.0,
      "step": 0.01
    },
    {
      "id": "text-effect-speed",
      "name": "Effect speed",
      "pluginId": "text",
      "min": 0.0,
      "max": 5.0,
      "step": 0.05
    },
    {
      "id": "text-brightness",
      "name": "Text brightness",
      "pluginId": "text",
      "min": 0.0,
      "max": 5.0,
      "step": 0.05
    },
    {
      "id": "text-glow",
      "name": "Text glow",
      "pluginId": "text",
      "min": 0.0,
      "max": 4.0,
      "step": 0.05
    }
  ],
  "numericDefaults": {
    "text-size": 100.0,
    "text-speed": 18.5,
    "text-jitter": 0.38,
    "text-effect-amount": 0.5,
    "text-effect-speed": 1.0,
    "text-brightness": 1.0,
    "text-glow": 1.0
  },
  "defaults": {
    "text-style": "laser",
    "text-color": "red",
    "text-custom-color": "#ff231c",
    "text-font": "geo",
    "text-content": "-dmg",
    "text-effect": "none",
    "text-laser-color": "#ff231c",
    "text-laser-color-enabled": false,
    "text-flat-color": "#ff231c",
    "text-flat-color-enabled": false,
    "text-neon-color": "#ff231c",
    "text-neon-color-enabled": false,
    "text-outline-color": "#ff231c",
    "text-outline-color-enabled": false
  },
  "controlsHtml": "<div class=\"plugin-controls\"><label>Text style <select id=\"text-style\"><option value=\"laser\">Laser tracing</option><option value=\"flat\">Flat color</option><option value=\"neon\">Neon fill</option><option value=\"outline\">Clean outline</option></select></label><label>Laser color <input id=\"text-laser-color\" type=\"color\" value=\"#ff231c\" aria-label=\"Laser text color\"></label><input id=\"text-laser-color-enabled\" type=\"checkbox\" hidden><label>Flat color <input id=\"text-flat-color\" type=\"color\" value=\"#ff231c\" aria-label=\"Flat text color\"></label><input id=\"text-flat-color-enabled\" type=\"checkbox\" hidden><label>Neon color <input id=\"text-neon-color\" type=\"color\" value=\"#ff231c\" aria-label=\"Neon text color\"></label><input id=\"text-neon-color-enabled\" type=\"checkbox\" hidden><label>Outline color <input id=\"text-outline-color\" type=\"color\" value=\"#ff231c\" aria-label=\"Outline text color\"></label><input id=\"text-outline-color-enabled\" type=\"checkbox\" hidden><label hidden>Text color <select id=\"text-color\"><option value=\"red\">Tesseract red</option><option value=\"crimson\">Crimson</option><option value=\"white\">White</option><option value=\"gray\">Silver gray</option><option value=\"amber\">Amber</option><option value=\"green\">CRT green</option><option value=\"cyan\">Cyan</option><option value=\"blue\">Electric blue</option><option value=\"purple\">Violet</option><option value=\"pink\">Hot pink</option><option value=\"custom\">Custom</option></select></label><label hidden>Custom color <input id=\"text-custom-color\" type=\"color\" value=\"#ff231c\" style=\"width:30px;height:21px;padding:0\"></label><div class=\"text-font-field\"><label id=\"text-font-label\" for=\"google-font-search\">Font</label><input id=\"text-font\" type=\"text\" hidden value=\"geo\"><div class=\"font-picker-host\" data-font-control=\"text-font\"></div></div><label>Text <textarea id=\"text-content\" rows=\"2\" spellcheck=\"false\" aria-description=\"Up to five lines\" style=\"width:11em;resize:vertical;max-height:6em\">-dmg</textarea></label><label>Font size <input id=\"text-size\" type=\"range\" min=\"10\" max=\"120\" step=\"1\" value=\"100\"><output for=\"text-size\">100%</output></label><label>Scan speed <input id=\"text-speed\" type=\"range\" min=\"2\" max=\"45\" step=\"0.5\" value=\"18.5\"><output for=\"text-speed\">18.5 Hz</output></label><label>Jitter / flicker <input id=\"text-jitter\" type=\"range\" min=\"0\" max=\"1\" step=\"0.02\" value=\"0.38\"><output for=\"text-jitter\">38%</output></label><label>Text effect <select id=\"text-effect\"><option value=\"none\">None</option><option value=\"tears\">Signal tears</option><option value=\"rgb\">RGB split</option><option value=\"crt\">CRT scanlines</option><option value=\"flicker\">Power flicker</option><option value=\"echo\">Ghost echoes</option><option value=\"meltdown\">Signal meltdown</option></select></label><label>Effect intensity <input id=\"text-effect-amount\" type=\"range\" min=\"0\" max=\"1\" step=\"0.01\" value=\"0.5\"><output for=\"text-effect-amount\">50%</output></label><label>Effect speed <input id=\"text-effect-speed\" type=\"range\" min=\"0\" max=\"5\" step=\"0.05\" value=\"1\" title=\"Follows the music timeline; zero freezes the effect\"><output for=\"text-effect-speed\">1.00\u00d7</output></label><label>Text brightness <input id=\"text-brightness\" type=\"range\" min=\"0\" max=\"5\" step=\"0.05\" value=\"1\"><output for=\"text-brightness\">1.00\u00d7</output></label><label>Text glow <input id=\"text-glow\" type=\"range\" min=\"0\" max=\"4\" step=\"0.05\" value=\"1\"><output for=\"text-glow\">1.00\u00d7</output></label></div>"
};
