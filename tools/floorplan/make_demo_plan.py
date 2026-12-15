"""Erfundene Beispielwohnung fuer die Demo, Draufsicht "ohne Decke" mit Materialien, Bodenbelaegen und Schattenwurf.
Ausgabe: floorplan.svg und floorplan_balkon.svg (mit Balkon, Zeichenflaeche nach oben erweitert), dazu
weihnachten_<n>[_balkon].svg (Adventskranz mit n brennenden Kerzen, Sterne), jeweils auch _quer (90 Grad gedreht).
Aufruf: python3 tools/floorplan/make_demo_plan.py public/floorplan
Koordinaten passen zu src/app/core/config (LAMPS, MAP_SENSORS, VACUUM.rooms ...).
"""
import math, os, sys

OUT = sys.argv[1]
W, H = 808, 1172
VX = -4   # viewBox-Versatz: linke Aussenwand bei X0 = 5, rechte bei XE = 795
VY = -52  # Platz fuer den Balkon (y < 0) in floorplan_balkon.svg, muss zu FLOORPLAN.balcony passen

X0, XL, XB, XE = 5, 330, 540, 795      # Aussenwand links, Flurstich, Kueche/Bad, Aussenwand rechts
XS = 470                                 # Flurstich rechts = Schlafzimmer links
Y0, YK, YL, YF, Y1 = 20, 330, 520, 640, 1100
XW0, XW1, YE, YBK = 40, 500, Y0, -40     # Balkon vor dem Wohnzimmer, Bruestung bei YBK

ROOMS = {
    "wohnen": [(X0, Y0), (XB, Y0), (XB, YL), (X0, YL)],
    "kuche": [(XB, Y0), (XE, Y0), (XE, YK), (XB, YK)],
    "bad": [(XB, YK), (XE, YK), (XE, YF), (XB, YF)],
    "flur": [(X0, YL), (XB, YL), (XB, YF), (XS, YF), (XS, Y1), (XL, Y1), (XL, YF), (X0, YF)],
    "buro": [(X0, YF), (XL, YF), (XL, Y1), (X0, Y1)],
    "schlafzimmer": [(XS, YF), (XE, YF), (XE, Y1), (XS, Y1)],
}
FLOOR = {"kuche": "ktile", "wohnen": "oak", "bad": "tile", "flur": "oak", "schlafzimmer": "oak", "buro": "oak"}
OUTLINE = [(X0, Y0), (XE, Y0), (XE, Y1), (X0, Y1)]

parts, gaps, windows, door_parts = [], [], [], []


def pts(poly):
    return " ".join(f"{x},{y}" for x, y in poly)


def box(x, y, w, h, fill, r=2, sh="sh", stroke="rgba(0,0,0,0.18)", sw=0.8, extra=""):
    f = f' filter="url(#{sh})"' if sh else ""
    parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" '
                 f'stroke-width="{sw}"{f}{extra}/>')


def circ(cx, cy, r, fill, sh="sh", stroke="rgba(0,0,0,0.18)", sw=0.8):
    f = f' filter="url(#{sh})"' if sh else ""
    parts.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{f}/>')


def ln(x1, y1, x2, y2, color="rgba(0,0,0,0.2)", sw=1):
    parts.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{sw}" stroke-linecap="round"/>')


# --- Moebel-Bausteine -------------------------------------------------------------------------------
def chair(cx, cy, facing, seat="url(#woodL)", back="url(#woodD)"):
    box(cx - 12, cy - 12, 24, 24, seat, 5)
    b = {"s": (cx - 12, cy - 14, 24, 6), "n": (cx - 12, cy + 8, 24, 6),
         "e": (cx - 14, cy - 12, 6, 24), "w": (cx + 8, cy - 12, 6, 24)}[facing]
    box(*b, back, 2)


def cabinet(x, y, w, h, doors, fill="url(#white)", sh="sh2"):
    box(x, y, w, h, fill, 2, sh)
    for i in range(1, doors):
        if w >= h:
            ln(x + w * i / doors, y + 2, x + w * i / doors, y + h - 2)
        else:
            ln(x + 2, y + h * i / doors, x + w - 2, y + h * i / doors)


def kallax(x, y, w, h, cx, cy):
    box(x, y, w, h, "url(#white)", 1, "sh2")
    colors = ["#c9b79c", "#7d8b74", None, "#b5654a", None, "#d9d4c7", "#6f7f92", None]
    k = 0
    for i in range(cx):
        for j in range(cy):
            c = colors[k % len(colors)]; k += 1
            if c:
                box(x + 3 + i * (w - 6) / cx, y + 3 + j * (h - 6) / cy, (w - 6) / cx - 3, (h - 6) / cy - 3, c, 1, None, "none")


def floor_lamp(cx, cy, r=14):
    parts.append(f'<circle cx="{cx}" cy="{cy}" r="{r * 2.6}" fill="url(#glow)"/>')
    circ(cx, cy, r, "url(#shade)", "sh2", "rgba(150,120,60,0.5)")
    circ(cx, cy, 3, "#fff8e0", None, "none")


def plant(cx, cy, r=16):
    circ(cx, cy, r * 0.55, "#8a6a4f", "sh")                          # Topf
    for i, a in enumerate(range(0, 360, 30)):
        rr = r * (1.0 if i % 2 else 0.8)
        x2, y2 = cx + rr * math.cos(math.radians(a)), cy + rr * math.sin(math.radians(a))
        parts.append(f'<path d="M {cx} {cy} Q {(cx + x2) / 2 + 3} {(cy + y2) / 2 - 3} {x2:.1f} {y2:.1f}" '
                     f'stroke="{"#4f7d3a" if i % 2 else "#6c9a4a"}" stroke-width="4" stroke-linecap="round" fill="none"/>')


def rug(x, y, w, h, fill, r=4, border="rgba(255,255,255,0.35)"):
    box(x, y, w, h, fill, r, None, border, 3)


def door(hx, hy, length, wall, opening):
    if wall == "h":
        ex, ey = hx + length, hy
        lx, ly = hx, hy + opening * abs(length)
    else:
        ex, ey = hx, hy + length
        lx, ly = hx + opening * abs(length), hy
    gaps.append((hx, hy, ex, ey))
    cross = (ex - hx) * (ly - hy) - (ey - hy) * (lx - hx)
    sweep = 1 if cross > 0 else 0
    door_parts.append(f'<line x1="{hx}" y1="{hy}" x2="{lx}" y2="{ly}" stroke="#fbfaf7" stroke-width="5" '
                      f'stroke-linecap="round" filter="url(#sh)"/>')
    door_parts.append(f'<circle cx="{hx}" cy="{hy}" r="3" fill="#2e3236"/>')


# --- Wohn- und Essbereich -----------------------------------------------------------------------------
box(9, 30, 37, 90, "url(#glass)", 1, "sh2", "rgba(90,120,140,0.6)", 1.2)        # Glasregal
for j in range(1, 4):
    ln(9, 30 + 22 * j, 46, 30 + 22 * j, "rgba(90,120,140,0.5)")
box(10, 200, 36, 170, "url(#woodM)", 2, "sh2")                     # TV-Lowboard
box(4, 215, 9, 140, "url(#black)", 1, "sh2")                        # Fernseher an der Wand
box(22, 236, 18, 24, "#3a3a3c", 2, "sh")                            # Konsole
circ(30, 340, 11, "#1d1d1f", "sh")                                  # Lautsprecher
rug(70, 196, 170, 178, "url(#rug)", 6)
box(118, 246, 74, 82, "url(#woodL)", 6, "sh2")                      # Couchtisch
circ(140, 268, 6, "#f3f0ea", "sh")
box(258, 186, 62, 210, "url(#velvet)", 10, "sh2")                   # Sofa, Blick zum Fernseher
box(304, 186, 16, 210, "url(#velvetD)", 6, "sh")                    # Rueckenlehne
box(258, 186, 62, 14, "url(#velvetD)", 5, None)
box(258, 382, 62, 14, "url(#velvetD)", 5, None)
for y in (204, 262, 320):
    box(264, y, 38, 54, "url(#velvetC)", 8, "sh")
box(268, 210, 16, 24, "#e8d9bd", 5, "sh")
circ(140, 430, 30, "url(#velvet)", "sh2")                           # Sessel
circ(140, 434, 19, "url(#velvetC)", "sh")
floor_lamp(296, 170, 12)                                            # Stehlampe am Sofa
parts.append('<g transform="rotate(-20 60 470)">')                   # Barwagen
box(38, 456, 44, 28, "url(#woodD)", 2, "sh2")
for x in (46, 56, 66, 76):
    circ(x, 470, 3.2, "#5a8a5a" if x % 20 else "#a0522d", None, "none")
parts.append('</g>')
box(235, 508, 30, 8, "#f4f4f4", 2, "sh")                            # Station des Saugroboters
circ(250, 488, 16, "url(#white)", "sh2")
circ(250, 497, 4, "#2b2b2b", None, "none")
box(330, 474, 90, 40, "url(#glass)", 1, "sh2", "rgba(90,120,140,0.6)", 1.2)   # Vitrine
for i in range(1, 4):
    ln(330 + 22.5 * i, 474, 330 + 22.5 * i, 514, "rgba(90,120,140,0.5)")
cabinet(496, 350, 40, 120, 3, "url(#woodD)")                         # Sideboard
parts.append('<circle cx="516" cy="380" r="24" fill="url(#glow)"/>')
circ(516, 380, 7, "url(#shade)", "sh")
for cx in (410, 470):                                               # Esstisch, oval, sechs Stuehle
    chair(cx, 128, "s", "url(#woodL)", "url(#woodD)")
    chair(cx, 232, "n", "url(#woodL)", "url(#woodD)")
chair(356, 180, "e", "url(#woodL)", "url(#woodD)")
chair(524, 180, "w", "url(#woodL)", "url(#woodD)")
box(370, 140, 140, 80, "url(#woodM)", 38, "sh2")
parts.append('<circle cx="410" cy="180" r="40" fill="url(#glow)"/>')   # Pendelleuchte
circ(410, 180, 15, "url(#shade)", "sh2")
circ(410, 180, 4, "#fff3d0", None, "none")
plant(70, 40, 15)
plant(520, 290, 16)
plant(320, 455, 13)
door(300, Y0, 70, "h", 1)                                           # Balkontuer
door(160, YL, 70, "h", -1)
gaps.append((XB, 70, XB, 300))                                      # offen zur Kueche

# --- Balkon -------------------------------------------------------------------------------------------
balcony = []
_bk = len(parts)
box(80, -32, 84, 44, "url(#woodL)", 3, "sh2")                      # Balkontisch
box(440, -34, 44, 46, "url(#black)", 6, "sh2")                     # Grill
for k in range(4):
    ln(446, -26 + k * 10, 478, -26 + k * 10, "rgba(255,255,255,0.18)", 1.4)
plant(250, -14, 13)
plant(380, -14, 11)
for i in range(42):                                                 # Lichterkette an der Bruestung
    balcony.append(f'<circle cx="{46 + i * 10.8:.1f}" cy="{YBK + 3}" r="2.4" fill="#ffd36b"/>')
balcony.append(f'<line x1="{XW0 + 2}" y1="{YBK + 3}" x2="{XW1 - 2}" y2="{YBK + 3}" stroke="url(#glowLine)" stroke-width="10" opacity="0.55"/>')
balcony_parts = parts[_bk:]
del parts[_bk:]

# --- Kueche -------------------------------------------------------------------------------------------
box(546, 26, 243, 42, "url(#worktop)", 1, "sh2")                   # Zeile unter dem Fenster
box(640, 32, 46, 30, "url(#metal)", 4, None, "rgba(0,0,0,0.3)")    # Spuele
circ(663, 32, 3, "#8a8f94", None, "none")
box(560, 34, 26, 20, "#d9d9d9", 3, "sh")                           # Kaffeemaschine
box(747, 68, 42, 200, "url(#worktop)", 1, "sh2")                   # Zeile an der Wand mit Kochfeld
box(751, 110, 34, 62, "#1b1c1e", 3, None)
for cy in (126, 156):
    for cx in (760, 776):
        circ(cx, cy, 6, "none", None, "rgba(255,255,255,0.35)", 1.2)
box(745, 272, 44, 52, "url(#white)", 2, "sh2")                     # Kuehlschrank
ln(747, 298, 787, 298)
box(600, 150, 110, 60, "url(#white)", 3, "sh2")                    # Kochinsel
box(604, 154, 102, 52, "url(#worktop)", 2, None)
for cx in (622, 655, 688):
    circ(cx, 228, 11, "url(#black)", "sh")                          # Hocker
plant(565, 305, 13)

# --- Bad ----------------------------------------------------------------------------------------------
box(560, 336, 80, 44, "url(#white)", 4, "sh2")                     # Waschtisch
parts.append('<ellipse cx="600" cy="358" rx="22" ry="12" fill="url(#basin)" stroke="rgba(0,0,0,0.15)"/>')
box(565, 334, 70, 5, "url(#mirror)", 1, None)
box(775, 350, 14, 40, "url(#white)", 3, "sh2")                     # WC
parts.append('<ellipse cx="755" cy="370" rx="21" ry="16" fill="url(#white)" stroke="rgba(0,0,0,0.2)" filter="url(#sh)"/>')
parts.append('<ellipse cx="753" cy="370" rx="14" ry="10" fill="#e3e8ea" stroke="rgba(0,0,0,0.1)"/>')
box(600, 578, 190, 56, "url(#white)", 10, "sh2")                   # Badewanne
parts.append('<rect x="610" y="586" width="170" height="40" rx="18" fill="url(#showerTray)" stroke="rgba(120,140,150,0.5)"/>')
circ(770, 606, 4, "url(#metal)", None)
circ(580, 440, 16, "url(#wicker)", "sh2")                          # Waeschekorb
rug(640, 520, 90, 36, "#b9c9bf", 8)
door(XB, 545, 60, "v", 1)

# --- Flur ---------------------------------------------------------------------------------------------
rug(60, 556, 230, 50, "url(#runner)", 4)
box(9, 528, 40, 72, "url(#black)", 2, "sh2")                       # Schrank mit Router und Zaehler
box(13, 586, 32, 10, "url(#woodM)", 1, None)
parts.append('<circle cx="29" cy="548" r="24" fill="url(#glow)"/>')
circ(29, 548, 7, "url(#shade)", "sh")
box(336, 900, 36, 150, "url(#crate)", 2, "sh2")                    # Schuhregal aus Holzkisten
for y in (937, 975, 1012):
    ln(336, y, 372, y, "rgba(70,45,25,0.5)", 1.4)
for i in range(15):                                                 # Lichterkette am Schuhregal
    parts.append(f'<circle cx="368" cy="{906 + i * 9.8:.1f}" r="2.4" fill="#ffd36b"/>')
parts.append('<line x1="368" y1="902" x2="368" y2="1048" stroke="url(#glowLine)" stroke-width="10" opacity="0.55"/>')
box(464, 760, 5, 90, "url(#mirror)", 1, None)                      # Spiegel
for y, c in ((900, "#2f3338"), (922, "#4a6b5a"), (944, "#c0392b")):
    box(448, y - 9, 18, 16, c, 6, "sh")                             # Jacken an der Garderobe
plant(445, 668, 14)
door(365, Y1, 80, "h", -1)                                          # Wohnungstuer

# --- Buero --------------------------------------------------------------------------------------------
box(11, 770, 70, 180, "url(#woodL)", 3, "sh2")                     # Schreibtisch am Fenster
box(15, 830, 14, 54, "#e4e4e4", 2, "sh")
box(44, 840, 18, 30, "#e4e4e4", 3, "sh")
circ(110, 860, 20, "url(#black)", "sh2")                            # Buerostuhl
box(128, 844, 9, 32, "#2a2a2c", 4, "sh")
kallax(60, 646, 160, 40, 4, 2)
box(250, 648, 62, 44, "url(#white)", 2, "sh2")                     # Drucker
box(260, 652, 42, 30, "#3a3a3c", 2, "sh")
circ(262, 1040, 28, "url(#velvet)", "sh2")                          # Lesesessel
circ(262, 1044, 18, "url(#velvetC)", "sh")
floor_lamp(300, 985)
plant(30, 1070, 14)
door(XL, 720, 70, "v", -1)

# --- Schlafzimmer -------------------------------------------------------------------------------------
box(510, 650, 44, 40, "url(#woodL)", 2, "sh2")                     # Nachttische
box(746, 650, 44, 40, "url(#woodL)", 2, "sh2")
box(560, 652, 180, 230, "url(#linenD)", 6, "sh2")                  # Bett
box(560, 648, 180, 18, "url(#headboard)", 4, "sh")
box(574, 672, 70, 40, "url(#linen)", 9, "sh")
box(656, 672, 70, 40, "url(#linen)", 9, "sh")
box(564, 722, 172, 156, "url(#duvet)", 12, "sh")
rug(580, 900, 140, 80, "url(#rug2)", 5)
cabinet(476, 790, 56, 230, 3, "url(#white)")                        # Kleiderschrank
cabinet(580, 1050, 160, 44, 3, "url(#woodL)")                       # Lowboard unterm Fenster
plant(770, 1070, 13)
plant(500, 1070, 12)
door(XS, 700, 66, "v", 1)

windows += [(50, Y0, 280, Y0), (390, Y0, 520, Y0), (600, Y0, 760, Y0), (XE, 430, XE, 540),
            (X0, 760, X0, 960), (60, Y1, 280, Y1), (XE, 760, XE, 960), (560, Y1, 760, Y1)]

# --- Definitionen ------------------------------------------------------------------------------------
def lg(id_, c1, c2, x2="1", y2="1"):
    return (f'<linearGradient id="{id_}" x1="0" y1="0" x2="{x2}" y2="{y2}"><stop offset="0" stop-color="{c1}"/>'
            f'<stop offset="1" stop-color="{c2}"/></linearGradient>')


def rg(id_, c1, c2, o2="1"):
    return (f'<radialGradient id="{id_}" cx="0.4" cy="0.35" r="0.75"><stop offset="0" stop-color="{c1}"/>'
            f'<stop offset="1" stop-color="{c2}" stop-opacity="{o2}"/></radialGradient>')


oak_rows = ""
tones = ["#cdb08a", "#c4a67f", "#d4b893", "#bea078", "#c9ab84", "#d6bb97"]   # helle Esche
for row in range(4):
    off = (row * 47) % 160
    for k in range(-1, 3):
        x = k * 160 + off
        oak_rows += (f'<rect x="{x}" y="{row * 16}" width="160" height="16" fill="{tones[(row * 3 + k) % 6]}" '
                     f'stroke="#e2c89f" stroke-opacity="0.5" stroke-width="0.8"/>')
defs = ("<defs>"
        '<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="1.5" dy="2.5" stdDeviation="1.6" flood-opacity="0.35"/></filter>'
        '<filter id="sh2" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="3" dy="5" stdDeviation="3.2" flood-opacity="0.38"/></filter>'
        '<filter id="wallsh" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="5"/></filter>'
        f'<pattern id="oak" width="320" height="64" patternUnits="userSpaceOnUse">{oak_rows}</pattern>'
        '<pattern id="tile" width="26" height="26" patternUnits="userSpaceOnUse"><rect width="26" height="26" fill="#dfe8e4" stroke="#c4d1cb" stroke-width="1.2"/></pattern>'
        '<pattern id="ktile" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#e6dfd4" stroke="#d2c8b8" stroke-width="1.2"/><circle cx="10" cy="12" r="1.6" fill="#c9bba5"/><circle cx="29" cy="27" r="1.2" fill="#b7a78f"/><circle cx="31" cy="8" r="1" fill="#cfc2ae"/></pattern>'
        '<pattern id="crate" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" fill="#b98a5c"/><rect y="0" width="32" height="7" fill="#c89a6a"/><rect y="12" width="32" height="7" fill="#c89a6a"/><rect y="24" width="32" height="7" fill="#c89a6a"/></pattern>'
        '<pattern id="runner" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#8c3f35"/><path d="M0 7 L7 0 L14 7 L7 14 Z" fill="#a85a45"/></pattern>'
        '<pattern id="rug" width="18" height="18" patternUnits="userSpaceOnUse"><rect width="18" height="18" fill="#cfc6b6"/><path d="M0 18 L18 0" stroke="#bfb4a1" stroke-width="3"/></pattern>'
        '<pattern id="greyrug" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#8d9196"/><rect width="4" height="4" fill="#969a9f"/></pattern>'
        '<pattern id="pantry" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#d8d4cd"/><path d="M0 12 L12 0" stroke="#c9c4bb" stroke-width="1.5"/></pattern>'
        '<pattern id="deck" width="40" height="14" patternUnits="userSpaceOnUse"><rect width="40" height="14" fill="#a99f94"/><rect width="40" height="7" fill="#b2a99e"/><path d="M0 7 H40 M0 14 H40" stroke="#8f867c" stroke-width="0.8"/></pattern>'
        '<pattern id="rug2" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#e9e3d8"/><circle cx="5" cy="5" r="1.6" fill="#d6cdbd"/></pattern>'
        + lg("headboard", "#9a7b5c", "#7a5d42") + lg("velvet", "#6d8c78", "#4f6b5a") + lg("velvetD", "#56735f", "#3f5849")
        + rg("velvetC", "#7d9c88", "#5d7a67") + lg("linenD", "#c9bfb0", "#b3a897")
        + lg("white","#ffffff", "#e6e5e1") + lg("woodL", "#e2c49b", "#c09868") + lg("woodM", "#b88a5e", "#946a44")
        + lg("woodD", "#7a5639", "#563a26") + lg("black", "#4a4a4d", "#1c1c1e") + lg("fabric", "#7b7f84", "#5f6368")
        + lg("fabricD", "#5c6065", "#46494d") + rg("cushion", "#8f9398", "#6c7075") + lg("linen", "#ffffff", "#e9e7e2")
        + lg("duvet", "#fbfaf7", "#e2ded6") + lg("worktop", "#ab8f72", "#8c7259") + rg("metal", "#f2f4f5", "#a9afb4")
        + lg("mirror", "#e8f2f7", "#9fb4c0") + rg("basin", "#ffffff", "#d9dfe2") + rg("wicker", "#d2b48c", "#a5814f")
        + lg("showerTray", "#f4f6f7", "#dfe5e8") + lg("glass", "#d8eef7", "#a9cfdf")
        + rg("shade", "#fffaf0", "#efd9a6")
        + '<radialGradient id="glow"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.55"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>'
        + '<linearGradient id="glowLine"><stop offset="0" stop-color="#ffd36b"/><stop offset="1" stop-color="#ffb84d"/></linearGradient>'
        + "</defs>")

BALCONY = [(XW0, YBK), (XW1, YBK), (XW1, YE), (XW0, YE)]
balcony_floor = f'<polygon points="{pts(BALCONY)}" fill="url(#deck)"/>'
railing = (f'<polyline points="{XW0},{YE} {XW0},{YBK} {XW1},{YBK} {XW1},{YE}" fill="none" stroke="#4a4f55" stroke-width="5" '
           f'stroke-linejoin="round" filter="url(#sh)"/>')
floors = "".join(f'<polygon points="{pts(p)}" fill="url(#{FLOOR[k]})"/>' for k, p in ROOMS.items())
ao = ('<g stroke="#000" stroke-opacity="0.28" stroke-width="16" fill="none" filter="url(#wallsh)">'
      + "".join(f'<polygon points="{pts(p)}"/>' for p in ROOMS.values()) + "</g>")
walls = ('<g stroke="#2e3236" stroke-linejoin="miter" fill="none">'
         + "".join(f'<polygon points="{pts(p)}" stroke-width="9"/>' for p in ROOMS.values())
         + f'<polygon points="{pts(OUTLINE)}" stroke-width="15"/></g>')
gap_svg = "".join(f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="#c9ab84" stroke-width="16"/>' for a, b, c, d in gaps)
win_svg = "".join(f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="#f4f6f7" stroke-width="15"/>'
                  f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="#a8d8f0" stroke-width="7"/>'
                  f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="#e9f6fc" stroke-width="1.5"/>' for a, b, c, d in windows)


def label_svg(items):
    return ('<g font-family="-apple-system,Roboto,Helvetica,Arial,sans-serif" font-size="17" font-weight="600" text-anchor="middle">'
            + "".join(f'<rect x="{x - len(t) * 5.6 - 10}" y="{y - 17}" width="{len(t) * 11.2 + 20}" height="24" rx="12" '
                      f'fill="rgba(255,255,255,0.78)"/><text x="{x}" y="{y}" fill="#3d4650">{t}</text>' for t, x, y in items)
            + "</g>")


GLOW = ('<defs><radialGradient id="g"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.5"/>'
        '<stop offset="1" stop-color="#ffb84d" stop-opacity="0.22"/></radialGradient></defs>')

# Zwei Varianten, die Einstellung "Balkon im Grundriss" waehlt: ohne Balkon (Suffix "") und mit (_balkon, Zeichenflaeche
# nach oben um VY erweitert). Querformat fuer breite Bildschirme: 90 Grad im Uhrzeigersinn, Norden rechts.
VARIANTS = {"": (0, 1120), "_balkon": (VY, H)}


def write(name, body, vy, h):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VX} {vy} {W} {h}" width="{W}" height="{h}">{body}</svg>\n')


def write_quer(name, body, vy, h):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {h} {W}" width="{h}" height="{W}">'
                f'<g transform="matrix(0 1 -1 0 {h + vy} {-VX})">{body}</g></svg>\n')


def both(name, body, vy, h):
    write(f"{name}.svg", body, vy, h)
    write_quer(f"{name}_quer.svg", body, vy, h)


house = defs + floors + ao + "".join(parts)
rest = walls + gap_svg + win_svg + "".join(door_parts)
for suffix, (vy, h) in VARIANTS.items():
    with_balcony = suffix == "_balkon"
    both(f"floorplan{suffix}", (defs + balcony_floor + floors + ao + "".join(parts) + "".join(balcony_parts) + railing
                                + "".join(balcony) + rest) if with_balcony else house + rest, vy, h)

# --- Weihnachten: eigene Ebene ueber dem Grundriss, das Dashboard zeigt sie mit der Einstellung Weihnachtsdeko --------
def christmas(lit):
    x = []
    cx, cy = 470, 180                                            # Adventskranz auf dem Esstisch
    x.append(f'<circle cx="{cx}" cy="{cy}" r="17" fill="none" stroke="#2f5d34" stroke-width="10" filter="url(#sh)"/>')
    for i, a in enumerate(range(0, 360, 20)):
        r = 17 + (3 if i % 2 else -3)
        x.append(f'<circle cx="{cx + r * math.cos(math.radians(a)):.1f}" cy="{cy + r * math.sin(math.radians(a)):.1f}" '
                 f'r="4" fill="{"#3f7a44" if i % 2 else "#24502a"}"/>')
    for k, a in enumerate((225, 315, 45, 135)):
        kx, ky = cx + 17 * math.cos(math.radians(a)), cy + 17 * math.sin(math.radians(a))
        x.append(f'<circle cx="{kx:.1f}" cy="{ky:.1f}" r="4.6" fill="#c0392b" stroke="#8e2a20" stroke-width="0.8" filter="url(#sh)"/>')
        if k < lit:
            x.append(f'<circle cx="{kx:.1f}" cy="{ky:.1f}" r="11" fill="url(#glow)"/>')
            x.append(f'<circle cx="{kx:.1f}" cy="{ky:.1f}" r="2.2" fill="#fff3c4"/>')
    def star(sx, sy, big=13):
        def ring(n, r_out, r_in, turn):
            pts_ = []
            for k in range(n * 2):
                a = math.radians(k * 180 / n + turn)
                r = r_out if k % 2 == 0 else r_in
                pts_.append(f"{sx + r * math.cos(a):.1f},{sy + r * math.sin(a):.1f}")
            return " ".join(pts_)
        x.append(f'<circle cx="{sx}" cy="{sy}" r="{big * 2}" fill="url(#glow)"/>')
        x.append(f'<polygon points="{ring(12, big, big * 0.5, 0)}" fill="#f1d995" stroke="#d2ab52" stroke-width="0.8" filter="url(#sh)"/>')
        x.append(f'<polygon points="{ring(12, big * 0.72, big * 0.38, 15)}" fill="#fff4d2" stroke="#e0bd6a" stroke-width="0.6"/>')
        x.append(f'<circle cx="{sx}" cy="{sy}" r="{big * 0.22:.1f}" fill="#fffbea"/>')
    star(165, 36)
    star(680, 36, 11)
    star(170, 1084, 11)
    x.append('<rect x="623" y="1066" width="74" height="8" rx="2" fill="#7a5233" stroke="#5a3a22" stroke-width="0.8" filter="url(#sh)"/>')
    for k in range(7):
        kx = 629 + k * 10.3
        x.append(f'<circle cx="{kx:.1f}" cy="1070" r="8" fill="url(#glow)"/>')
        x.append(f'<circle cx="{kx:.1f}" cy="1070" r="2.4" fill="#f6f5f2" stroke="#d9d4c7" stroke-width="0.5"/>')
        x.append(f'<circle cx="{kx:.1f}" cy="1070" r="1.1" fill="#ffd36b"/>')
    px, py = 168, 300
    for a in range(0, 360, 60):
        lx, ly = px + 9 * math.cos(math.radians(a + 30)), py + 9 * math.sin(math.radians(a + 30))
        x.append(f'<ellipse cx="{lx:.1f}" cy="{ly:.1f}" rx="6" ry="3" fill="#3f7a44" transform="rotate({a + 30} {lx:.1f} {ly:.1f})"/>')
    for a in range(0, 360, 60):
        lx, ly = px + 6 * math.cos(math.radians(a)), py + 6 * math.sin(math.radians(a))
        x.append(f'<ellipse cx="{lx:.1f}" cy="{ly:.1f}" rx="6" ry="3.2" fill="#c0392b" stroke="#8e2a20" stroke-width="0.6" '
                 f'transform="rotate({a} {lx:.1f} {ly:.1f})" filter="url(#sh)"/>')
    x.append(f'<circle cx="{px}" cy="{py}" r="2.2" fill="#e8c547"/>')
    for by in (870, 887):
        x.append(f'<ellipse cx="364" cy="{by}" rx="10" ry="5.5" fill="#c0392b" stroke="#8e2a20" stroke-width="0.8" filter="url(#sh)"/>')
        x.append(f'<circle cx="352" cy="{by}" r="6.5" fill="#c0392b" stroke="#f6f5f2" stroke-width="2.6" filter="url(#sh)"/>')
        x.append(f'<circle cx="352" cy="{by}" r="3" fill="#5e1b14"/>')
    return GLOW_DEFS + "".join(x)

GLOW_DEFS = ('<defs><filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="1.5" dy="2.5" stdDeviation="1.6" flood-opacity="0.35"/></filter>'
             '<radialGradient id="glow"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.7"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient></defs>')
for n in range(5):
    for suffix, (vy, h) in VARIANTS.items():
        both(f"weihnachten_{n}{suffix}", christmas(n), vy, h)

print("ok", sorted(os.listdir(OUT)))

