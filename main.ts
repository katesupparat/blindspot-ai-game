// BlindSpot - Defensive Driving (MakeCode Arcade port)
// Controls: UP gas, DOWN brake, LEFT/RIGHT change lane, A mirror check, B flag nearest hazard
// On the menu: A = start, B = toggle rain

const W = 160, H = 120, PY = 97, PM = 1.5, DUR = 90, LIM = 17
const LX = [54, 80, 106]
const CAR = 0, BIKE = 1, PED = 2, BALL = 3
const MENU = 0, PLAY = 1, FREEZE = 2, REPLAY = 3, END = 4
const CAR_COLORS = [9, 10, 1, 7, 13, 6]
const CLUES = [
    "Brake lights came on ahead",
    "Slower car ahead, gap too small",
    "Motorcycle in your blind spot, no mirror check",
    "Pedestrian waiting at the curb stepped out",
    "A ball rolled out, a child was following"
]

class Obj {
    id = 0; k = 0; lane = 0
    x = 0; y = 0; v = 0; base = 0
    w = 0; h = 0; c = 0
    bt = -1; br = 0
    seen = -1; sd = 0; sv = 0
    dir = 0; trig = 0; walk = 0
    go = false; kid = false; tag = false; dead = false
}

// ---------- state ----------
let mode = MENU
let rain = false
let t = 0, v = 8, x = LX[1], lane = 1
let objs: Obj[] = []
let pts = 0, nid = 1, nextT = 1.5, dist = 0
let leadT = 0, tailT = 0, speedT = 0
let mir = 0, lastMir = -99
let lc = 0, lcOk = 0
let reac: number[] = []
let tot = 0, spot = 0, crashes = 0
let cause: Obj = null
let crashV = 0, hitX = 0, hitY = 0, freeT = 0
let gm = -1, gs = 99, ly = -999
let hist: number[][] = []
let snapAcc = 0
let rp = 0
let frozen: Obj[] = []

function rnd(a: number, b: number) { return a + Math.random() * (b - a) }
function beep(f: number, ms: number) { control.runInParallel(() => music.playTone(f, ms)) }

function setSize(o: Obj) {
    if (o.k == CAR) { o.w = 10; o.h = 17 }
    else if (o.k == BIKE) { o.w = 5; o.h = 12 }
    else if (o.k == BALL) { o.w = 3; o.h = 3 }
    else { o.w = o.kid ? 4 : 5; o.h = o.w }
}
function mk(k: number): Obj {
    const o = new Obj(); o.id = nid++; o.k = k; setSize(o); return o
}

function init() {
    t = 0; v = 8; x = LX[1]; lane = 1; objs = []; pts = 0; nid = 1; nextT = 1.5; dist = 0
    leadT = 0; tailT = 0; speedT = 0; mir = 0; lastMir = -99; lc = 0; lcOk = 0
    reac = []; tot = 0; spot = 0; crashes = 0; cause = null
    gm = -1; gs = 99; ly = -999; hist = []; snapAcc = 0; rp = 0
    for (let l = 0; l < 3; l++) {
        spawnCar(l, -15 - rnd(0, 10), false)
        spawnCar(l, -75 - rnd(0, 20), false)
    }
}

// ---------- spawning ----------
function laneFree(l: number, y: number) {
    for (const o of objs) if (o.k == CAR && o.lane == l && Math.abs(o.y - y) < 38) return false
    return true
}
function spawnCar(l: number, y: number, brk: boolean) {
    if (!laneFree(l, y)) return
    const o = mk(CAR)
    o.lane = l; o.x = LX[l]; o.y = y
    o.v = [9, 12, 15][l] + rnd(0, 1.5); o.base = o.v
    o.c = CAR_COLORS[randint(0, CAR_COLORS.length - 1)]
    o.bt = brk ? t + rnd(1.5, 3.5) : -1
    objs.push(o)
}
function spawnPed() {
    const side = Math.random() < 0.5 ? -1 : 1
    const o = mk(PED)
    o.x = side < 0 ? 31 : 129; o.y = -8; o.dir = -side
    o.trig = rnd(15, 32); o.walk = rnd(19, 25); o.c = 3
    objs.push(o)
}
function spawnKid() {
    const side = Math.random() < 0.5 ? -1 : 1
    const x0 = side < 0 ? 31 : 129
    const b = mk(BALL)
    b.x = x0; b.y = -8; b.dir = -side; b.trig = 5; b.walk = 27
    objs.push(b)
    const kd = new Obj(); kd.id = nid++; kd.k = PED; kd.kid = true; setSize(kd)
    kd.x = x0; kd.y = -8; kd.dir = -side; kd.trig = 31; kd.walk = 26; kd.c = 5
    objs.push(kd)
}
function director() {
    const r = Math.random()
    if (r < 0.30) spawnCar(randint(0, 2), -22, false)
    else if (r < 0.55) spawnCar(randint(0, 2), -22, true)
    else if (r < 0.82) spawnPed()
    else spawnKid()
}

function isHazard(o: Obj) { return o.k == PED || o.k == BALL || o.k == BIKE || (o.k == CAR && o.br == 1) }
function isVisible(o: Obj, px: number, mirOn: boolean) {
    return o.k != BIKE || mirOn || o.y < PY - 17 || Math.abs(o.x - px) < 15
}

// ---------- snapshots (compact, for the crash replay) ----------
function snap(): number[] {
    const a = [Math.round(x), Math.round(dist), mir > 0 ? 1 : 0, Math.round(ly), Math.round(gs * 10), objs.length]
    for (const o of objs) {
        a.push(o.id); a.push(o.k); a.push(Math.round(o.x)); a.push(Math.round(o.y))
        a.push(o.br | ((o.kid ? 1 : 0) << 1) | ((o.tag ? 1 : 0) << 2) | (o.c << 3))
    }
    return a
}
function decode(s: number[]): Obj[] {
    const out: Obj[] = []
    for (let i = 0; i < s[5]; i++) {
        const b = 6 + i * 5
        const o = new Obj()
        o.id = s[b]; o.k = s[b + 1]; o.x = s[b + 2]; o.y = s[b + 3]
        const f = s[b + 4]
        o.br = f & 1; o.kid = ((f >> 1) & 1) == 1; o.tag = ((f >> 2) & 1) == 1; o.c = f >> 3
        setSize(o); out.push(o)
    }
    return out
}

// ---------- game logic ----------
function crash(o: Obj) {
    crashes++; cause = o; crashV = v
    hitX = (x + o.x) / 2; hitY = (PY + o.y) / 2
    freeT = 1.3; mode = FREEZE
    hist.push(snap())
    frozen = decode(hist[hist.length - 1])
    rp = 0
    beep(110, 300)
}

function update(dt: number) {
    t += dt
    const a = rain ? 5 : 8
    v += (controller.up.isPressed() ? (rain ? 4 : 6) : -0.8) * dt
    if (controller.down.isPressed()) v -= a * dt
    v = Math.max(0, Math.min(26, v))
    x += (LX[lane] - x) * Math.min(1, dt * 7)
    dist += v * PM * dt
    mir = Math.max(0, mir - dt)
    if (v > LIM) speedT += dt
    nextT -= dt
    if (nextT <= 0) { director(); nextT = rnd(1.4, 2.8) }
    gm = -1; gs = 99; ly = -999
    let lead: Obj = null
    for (const o of objs) {
        if (o.k == CAR) {
            if (o.bt > 0 && t > o.bt && t < o.bt + 2.6) {
                o.br = 1; o.v = Math.max(2, o.v - 9 * dt)
                if (o.seen < 0) { o.seen = t; o.sd = (PY - o.y) / PM; o.sv = v; tot++ }
            } else {
                o.br = 0
                if (o.v < o.base) o.v += 3 * dt
            }
            for (const p of objs) {
                if (p.k == CAR && p != o && p.lane == o.lane && p.y < o.y && o.y - p.y < 27) o.v = Math.min(o.v, p.v)
            }
            o.y += (v - o.v) * PM * dt
            if (Math.abs(o.x - x) < 9 && o.y < PY - 8 && (lead == null || o.y > lead.y)) lead = o
        } else if (o.k == BIKE) {
            o.y += (v - o.v) * PM * dt
            if (isVisible(o, x, mir > 0) && o.seen < 0) { o.seen = t; o.sd = 0; o.sv = v; tot++ }
        } else {
            o.y += v * PM * dt
            if (!o.go && o.y > o.trig) o.go = true
            if (o.go) o.x += o.dir * o.walk * dt
            if (o.seen < 0 && o.y > 0) { o.seen = t; o.sd = (PY - o.y) / PM; o.sv = v; tot++ }
        }
        if (!o.dead && ((o.y > H + 30 && o.k != BIKE) || o.y < -40 || o.x < 15 || o.x > 145)) o.dead = true
        if (o.dead || o.k == BALL) continue
        if (Math.abs(o.x - x) < 4 + o.w / 2 && Math.abs(o.y - PY) < 7 + o.h / 2) { crash(o); return }
    }
    objs = objs.filter(o => !o.dead)
    if (lead) {
        const m = (PY - 8 - (lead.y + lead.h / 2)) / PM
        if (m < 70) {
            gm = m; gs = v > 0.5 ? m / v : 99; ly = lead.y + lead.h / 2
            leadT += dt
            if (gs < 2) tailT += dt
        }
    }
    snapAcc += dt
    if (snapAcc >= 0.1) {
        snapAcc = 0
        hist.push(snap())
        if (hist.length > 50) hist.shift()
    }
    if (t >= DUR) mode = END
}

game.onUpdate(function () {
    const dt = Math.min(0.05, game.eventContext().deltaTime)
    if (mode == PLAY) update(dt)
    else if (mode == FREEZE) {
        freeT -= dt
        if (freeT <= 0) mode = REPLAY
    } else if (mode == REPLAY) {
        rp += dt / 0.15
        if (rp >= hist.length - 1) mode = END
    }
})

// ---------- input ----------
function changeLane(d: number) {
    if (mode != PLAY) return
    const n = Math.max(0, Math.min(2, lane + d))
    if (n == lane) return
    lane = n; lc++
    if (t - lastMir < 5) lcOk++
}
function mirror() {
    if (mode != PLAY) return
    mir = 1.2; lastMir = t
    beep(520, 40)
}
function flag() {
    let best: Obj = null, bd = 100000
    for (const o of objs) {
        if (o.tag || !isHazard(o) || o.seen < 0 || !isVisible(o, x, mir > 0)) continue
        const d = Math.abs(o.x - x) + Math.abs(o.y - PY)
        if (d < bd) { bd = d; best = o }
    }
    if (best) {
        best.tag = true; spot++
        const r = t - best.seen
        reac.push(r)
        pts += 10 + (r < 1.5 ? 5 : 0)
        beep(880, 80)
    }
}
controller.left.onEvent(ControllerButtonEvent.Pressed, () => changeLane(-1))
controller.right.onEvent(ControllerButtonEvent.Pressed, () => changeLane(1))
controller.A.onEvent(ControllerButtonEvent.Pressed, () => mirror())
controller.B.onEvent(ControllerButtonEvent.Pressed, () => {
    if (mode == MENU) rain = !rain
    else if (mode == PLAY) flag()
})

// ---------- drawing ----------
function rr(n: number) { return Math.round(n) }

function drawScene(img: Image, os: Obj[], px: number, d: number, mirOn: boolean, lyy: number, gss: number, hl: number) {
    img.fill(7)
    img.fillRect(15, 0, 22, H, 11)
    img.fillRect(122, 0, 22, H, 11)
    img.fillRect(37, 0, 85, H, 15)
    img.fillRect(36, 0, 1, H, 13)
    img.fillRect(122, 0, 1, H, 13)
    const off = Math.floor(d) % 12
    for (let y = -12 + off; y < H; y += 12) {
        img.fillRect(67, y, 1, 6, 1)
        img.fillRect(93, y, 1, 6, 1)
    }
    // following-distance bracket
    if (lyy > -900) {
        const col = gss >= 3 ? 7 : gss >= 2 ? 5 : 2
        img.drawLine(rr(px), PY - 9, rr(px), rr(lyy), col)
        if (gss < 90) img.print("" + (Math.round(gss * 10) / 10) + "s", rr(px) + 4, rr((PY + lyy) / 2), col, image.font5)
    }
    for (const o of os) {
        if (!(isVisible(o, px, mirOn) || o.id == hl)) continue
        const ox = rr(o.x), oy = rr(o.y)
        if (o.k == CAR) {
            img.fillRect(ox - 5, oy - 8, 10, 17, o.c)
            img.fillRect(ox - 3, oy - 5, 6, 4, 15)
            const bc = o.br == 1 ? 2 : 14
            img.fillRect(ox - 5, oy + 7, 2, 2, bc)
            img.fillRect(ox + 3, oy + 7, 2, 2, bc)
            if (o.br == 1) img.fillRect(ox - 6, oy + 9, 12, 2, 2)
        } else if (o.k == BIKE) {
            img.fillRect(ox - 2, oy - 6, 4, 12, o.c)
            img.fillCircle(ox, oy - 1, 2, 15)
        } else if (o.k == BALL) {
            img.fillCircle(ox, oy, 3, 2)
            img.fillCircle(ox, oy, 2, 1)
        } else {
            img.fillCircle(ox, oy, o.kid ? 2 : 3, o.c)
            img.setPixel(ox, oy, 15)
        }
        if (o.tag) img.drawCircle(ox, oy, 8, 7)
        if (o.id == hl) {
            const pr = 9 + Math.floor(game.runtime() / 150) % 3
            img.drawCircle(ox, oy, pr, 5)
            img.drawCircle(ox, oy, pr + 1, 5)
        }
    }
    // player car
    img.fillRect(rr(px) - 5, PY - 8, 10, 17, 2)
    img.fillRect(rr(px) - 3, PY - 5, 6, 4, 15)
    if (mirOn) {
        img.drawRect(rr(px) - 26, PY - 5, 10, 30, 5)
        img.drawRect(rr(px) + 16, PY - 5, 10, 30, 5)
        img.print("MIRROR", rr(px) - 17, PY + 14, 5, image.font5)
    }
    if (rain) {
        for (let i = 0; i < 22; i++) {
            const rx = randint(0, W - 1), ry = randint(0, H - 4)
            img.drawLine(rx, ry, rx - 1, ry + 3, 9)
        }
    }
}

function caption(img: Image, a: string, b: string) {
    img.fillRect(0, H - 20, W, 20, 15)
    img.printCenter(a, H - 17, 5, image.font5)
    img.printCenter(b, H - 8, 1, image.font5)
}

scene.createRenderable(0, function (target: Image, camera: scene.Camera) {
    if (mode == MENU || (mode == END && hist.length == 0)) {
        drawScene(target, [], LX[1], 0, false, -999, 99, -1)
        target.fillRect(10, 22, 140, 76, 15)
        target.drawRect(10, 22, 140, 76, 1)
        target.printCenter("BLINDSPOT", 28, 5, image.font8)
        target.printCenter("City Rush - 90 seconds", 42, 1, image.font5)
        target.printCenter("UP gas  DOWN brake", 54, 1, image.font5)
        target.printCenter("L/R lane  A mirror", 63, 1, image.font5)
        target.printCenter("B flag hazard", 72, 1, image.font5)
        target.printCenter("A: START   B: RAIN " + (rain ? "ON" : "OFF"), 85, 5, image.font5)
    } else if (mode == PLAY) {
        drawScene(target, objs, x, dist, mir > 0, ly, gs, -1)
        target.fillRect(0, 0, W, 9, 12)
        const gapStr = (gm >= 0 && gs < 90) ? "" + (Math.round(gs * 10) / 10) : "-"
        target.print("" + Math.round(v * 3.6) + "kph GAP " + gapStr + " PTS " + pts + " T" + Math.max(0, Math.ceil(DUR - t)), 2, 2, 1, image.font5)
    } else if (mode == FREEZE) {
        const s = hist[hist.length - 1]
        drawScene(target, frozen, s[0], s[1], false, -999, 99, cause.id)
        target.fillCircle(rr(hitX), rr(hitY), 10, 5)
        target.fillCircle(rr(hitX), rr(hitY), 5, 2)
        const nm = cause.k == CAR ? "a car" : cause.k == BIKE ? "a motorcycle" : "a pedestrian"
        target.fillRect(0, H - 12, W, 12, 15)
        target.printCenter("IMPACT with " + nm, H - 9, 1, image.font5)
    } else if (mode == REPLAY) {
        const i = Math.min(hist.length - 1, Math.floor(rp))
        const s = hist[i]
        drawScene(target, decode(s), s[0], s[1], s[2] == 1, s[3], s[4] / 10, cause.id)
        caption(target, "REPLAY: 5s BEFORE IMPACT", "Watch the circled hazard")
    } else {
        const s = hist[hist.length - 1]
        drawScene(target, decode(s), s[0], s[1], false, -999, 99, -1)
    }
})

// ---------- results ----------
function grade(p: number) { return p < 0.1 ? "A" : p < 0.25 ? "B" : p < 0.5 ? "C" : "D" }

function showResults() {
    const a = rain ? 5 : 8
    if (cause) {
        const o = cause
        const k = o.k == CAR ? (o.seen >= 0 && o.br == 1 ? 0 : 1) : o.k == BIKE ? 2 : (o.kid ? 4 : 3)
        const sv = o.sv > 0 ? o.sv : crashV
        const need = sv * sv / (2 * a) + sv
        game.showLongText("COLLISION!\n\nMissed clue: " + CLUES[k] + ".\n\nWhen the clue appeared it was about " +
            Math.round(o.sd) + " m away. At " + Math.round(sv * 3.6) + " km/h you needed about " + Math.round(need) +
            " m to stop" + (rain ? " on a wet road" : "") + ".", DialogLayout.Full)
    } else {
        game.showLongText("DRIVE COMPLETE!", DialogLayout.Bottom)
    }
    const lp = leadT > 0 ? tailT / leadT : 0
    let rc = -1
    if (reac.length > 0) {
        let sum = 0
        for (const r of reac) sum += r
        rc = sum / reac.length
    }
    const mp = lc > 0 ? lcOk / lc : 1
    const mg = mp > 0.8 ? "A" : mp > 0.5 ? "B" : mp > 0.25 ? "C" : "D"
    game.showLongText("SAFETY SCORECARD\n" +
        "Following: " + grade(lp) + " (" + Math.round(lp * 100) + "% under 2s)\n" +
        "Mirror: " + mg + " (" + lcOk + "/" + lc + " lane chg)\n" +
        "Speed: " + grade(speedT / Math.max(t, 1) * 4) + " (" + Math.round(speedT) + "s over " + Math.round(LIM * 3.6) + ")\n" +
        "Hazards: " + spot + "/" + tot + (rc >= 0 ? " avg " + (Math.round(rc * 10) / 10) + "s" : "") + "\n" +
        "Crashes: " + crashes + "\n" +
        "Points: " + pts, DialogLayout.Full)
}

// ---------- main loop ----------
init()
mode = MENU
while (true) {
    mode = MENU
    pauseUntil(() => !controller.A.isPressed())
    pauseUntil(() => controller.A.isPressed())
    init()
    mode = PLAY
    pauseUntil(() => mode == END)
    showResults()
}