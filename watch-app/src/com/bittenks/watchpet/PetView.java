package com.bittenks.watchpet;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;

/**
 * Draws the whole screen (pet, buttons, overlays) on a Canvas and handles taps.
 * The geometry mirrors src/renderer/preview.js on the desktop.
 */
final class PetView extends View {
    interface Host {
        void vibrate(int ms);
    }

    private static final int MODE_MAIN = 0, MODE_STATS = 1, MODE_GAME = 2;
    private static final int G_ASK = 0, G_REVEAL = 1;
    private static final int ROUNDS = 5;
    private static final String[] STAGE_NAMES = {"ovo", "bebê", "jovem", "adulto"};
    private static final String[] STAT_NAMES = {"Barriga", "Alegria", "Energia", "Higiene", "Saúde"};

    private final PetConfig cfg;
    private final Pet pet;
    private final Host host;
    private final Paint pix = new Paint();
    private final Paint txt = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF rf = new RectF();
    private final char[][] grid = new char[16][16];
    private final Random rnd = new Random();
    private SimpleDateFormat timeFormat = new SimpleDateFormat("HH:mm", Locale.getDefault());

    private int S, px;
    private float ox, oy;
    private Shader bgShader;
    private boolean running;
    private long lastAdvance;
    private int lastStage = -1;

    private int mode = MODE_MAIN;
    private int anim = Pet.ANIM_NONE;
    private long animAt;
    private String bubble;
    private long bubbleUntil;
    private int gPhase, gRound, gWins, gAnswer;
    private long gAt;
    private float downX, downY;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            invalidate();
            postDelayed(this, 125);
        }
    };

    PetView(Context ctx, PetConfig cfg, Pet pet, Host host) {
        super(ctx);
        this.cfg = cfg;
        this.pet = pet;
        this.host = host;
        pix.setAntiAlias(false);
        pix.setStyle(Paint.Style.FILL);
        txt.setTextAlign(Paint.Align.CENTER);
        txt.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        setKeepScreenOn(false);
    }

    void setRunning(boolean r) {
        if (running == r) return;
        running = r;
        removeCallbacks(tick);
        if (r) {
            lastAdvance = 0;
            post(tick);
        }
    }

    void setUse24h(boolean use24h) {
        timeFormat = new SimpleDateFormat(use24h ? "HH:mm" : "h:mm", Locale.getDefault());
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        S = Math.min(w, h);
        ox = (w - S) / 2f;
        oy = (h - S) / 2f;
        px = Math.max(2, (int) Math.floor(S * cfg.petPx));
        int light = mix(cfg.background, Color.WHITE, 0.10f);
        bgShader = new RadialGradient(ox + S / 2f, oy + S * 0.42f, S * 0.62f, light, cfg.background, Shader.TileMode.CLAMP);
    }

    /* ------------------------------------------------------------------ */
    /* Drawing                                                             */
    /* ------------------------------------------------------------------ */
    @Override
    protected void onDraw(Canvas c) {
        if (S == 0) return;
        long now = System.currentTimeMillis();
        long up = SystemClock.uptimeMillis();
        if (now - lastAdvance > 10_000) {
            pet.advance(now);
            pet.save();
            lastAdvance = now;
        }
        int stage = pet.stage(now);
        if (lastStage >= 0 && stage != lastStage && !pet.dead) {
            if (stage == Pet.BABY) say("Oi! Eu sou " + cfg.name + "!", 3000, up);
            else if (stage == Pet.CHILD) say("Cresci! ✨", 3000, up);
            else if (stage == Pet.ADULT) say("Virei adulto! ✨", 3000, up);
            host.vibrate(60);
        }
        lastStage = stage;
        if (mode == MODE_GAME) stepGame(up, now);

        fill.setShader(bgShader);
        c.drawRect(0, 0, getWidth(), getHeight(), fill);
        fill.setShader(null);
        boolean night = !pet.dead && pet.born != 0 && pet.night(now);
        if (night) {
            fill.setColor(0x73000616);
            c.drawRect(0, 0, getWidth(), getHeight(), fill);
        }

        drawHeader(c, now, stage, night);
        if (pet.dead) {
            drawDead(c, up);
        } else if (stage == Pet.EGG) {
            drawEgg(c, up, now);
        } else {
            drawPoops(c);
            drawPet(c, up, now, stage);
            drawEffects(c, up);
            if (mode != MODE_GAME) drawButtons(c, up, now);
        }
        if (mode == MODE_GAME) drawGameHints(c, up);
        drawBubble(c, up);
        if (mode == MODE_STATS) drawStats(c, now, stage);
    }

    private float X(double f) { return (float) (ox + f * S); }
    private float Y(double f) { return (float) (oy + f * S); }
    private float petTop() { return Y(cfg.petY) - 8 * px; }

    private void drawHeader(Canvas c, long now, int stage, boolean night) {
        text(c, timeFormat.format(new Date(now)), X(0.5), Y(cfg.timeY), (float) (cfg.timeSize * S), 0xEEFFFFFF);
        String sub = pet.dead ? cfg.name : cfg.name + " · " + STAGE_NAMES[stage];
        if (night) sub = "🌙 " + sub;
        text(c, sub, X(0.5), Y(cfg.nameY), (float) (cfg.nameSize * S), 0xA6FFFFFF);
    }

    private void drawPet(Canvas c, long up, long now, int stage) {
        boolean asleep = pet.asleep(now);
        long ta = up - animAt;
        if (anim != Pet.ANIM_NONE && ta > animDuration(anim)) anim = Pet.ANIM_NONE;

        String face;
        int dx = 0, dy = 0, look = 0;
        boolean flip = false;
        if (asleep) face = "sleep";
        else if (anim == Pet.ANIM_EAT || anim == Pet.ANIM_SNACK) face = (ta / 350) % 2 == 0 ? "eat1" : "eat2";
        else if (anim == Pet.ANIM_NO) { face = "no"; dx = (ta / 110) % 2 == 0 ? -1 : 1; }
        else if (anim != Pet.ANIM_NONE) face = "happy";
        else if (pet.sick) face = "sick";
        else if (pet.hunger < 25 || pet.happy < 25 || pet.hygiene < 25) face = "sad";
        else if (up % 3600 < 170) face = "blink";
        else if (pet.happy > 85) face = "happy";
        else face = "normal";

        if (mode == MODE_GAME) {
            if (gPhase == G_REVEAL) { look = 1; flip = gAnswer == 0; dx = gAnswer == 0 ? -3 : 3; }
        } else if (!asleep && !pet.sick && anim == Pet.ANIM_NONE) {
            double ph = up / 2600.0;
            dx = (int) Math.round(2.5 * Math.sin(ph));
            flip = Math.cos(ph) < 0;
            look = 1;
        }
        if (!asleep && !pet.sick) dy = (up / (pet.happy > 60 ? 380 : 560)) % 2 == 0 ? 0 : -1;

        int i = stage - 1;
        compose(cfg.bodies[i], cfg.faceAt[i], cfg.faces.get(face), look, flip);
        float x = X(0.5) - 8 * px + dx * px;
        float y = petTop() + dy * px;
        drawShadow(c, X(0.5) + dx * px, petTop() + 16 * px);
        drawGrid(c, x, y, px, 255);

        if (asleep) {
            for (int k = 0; k < 3; k++) {
                float p = (float) (((up / 1100.0) + k / 3.0) % 1.0);
                txt.setTextSize(S * 0.04f * (0.7f + p * 0.7f));
                txt.setColor(withAlpha(0xFFFFFFFF, (int) (230 * (1 - p))));
                c.drawText("z", X(0.5) + 6 * px + p * 3 * px, petTop() + 3 * px - p * 5 * px, txt);
            }
        }
    }

    private void drawEffects(Canvas c, long up) {
        long ta = up - animAt;
        float cxp = X(0.5);
        float top = petTop();
        float icon = (float) (cfg.iconSize * S);
        switch (anim) {
            case Pet.ANIM_EAT:
            case Pet.ANIM_SNACK: {
                int bite = (int) Math.min(2, ta / 800);
                String food = cfg.actions[anim == Pet.ANIM_EAT ? 0 : 1];
                text(c, food, cxp + 7.5f * px, top + 11 * px, icon * (1.35f - bite * 0.3f), 0xFFFFFFFF);
                break;
            }
            case Pet.ANIM_HEARTS:
                for (int k = 0; k < 3; k++) {
                    float p = (ta - k * 220) / 1100f;
                    if (p < 0 || p > 1) continue;
                    text(c, "❤", cxp + (k - 1) * 4 * px, top + 2 * px - p * 4 * px, icon * 0.7f, withAlpha(0xFFFF5C7A, (int) (255 * (1 - p))));
                }
                break;
            case Pet.ANIM_CLEAN: {
                float p = Math.min(1f, ta / 900f);
                text(c, cfg.actions[3], cxp - 9 * px + p * 18 * px, top + 12 * px, icon, 0xFFFFFFFF);
                if (ta > 500) sparkles(c, ta, cxp, top);
                break;
            }
            case Pet.ANIM_MED: {
                float p = Math.min(1f, ta / 600f);
                text(c, cfg.actions[4], cxp, top - 1 * px + p * 4 * px, icon, withAlpha(0xFFFFFFFF, (int) (255 * (1 - p * 0.6f))));
                if (ta > 600) sparkles(c, ta, cxp, top);
                break;
            }
            default:
                break;
        }
    }

    private void sparkles(Canvas c, long ta, float cxp, float top) {
        float[][] pos = {{-6, 2}, {6, 4}, {-5, 12}, {7, 11}, {0, 0}};
        for (int k = 0; k < pos.length; k++) {
            boolean on = ((ta / 160) + k) % 2 == 0;
            if (on) text(c, "✨", cxp + pos[k][0] * px, top + pos[k][1] * px, (float) (cfg.iconSize * S * 0.55), 0xFFFFFFFF);
        }
    }

    private void drawPoops(Canvas c) {
        int p = Math.max(2, Math.round(px * 0.75f));
        for (int i = 0; i < pet.poops && i < cfg.poops.length; i++) {
            float x = X(cfg.poops[i][0]) - 4 * p;
            float y = Y(cfg.poops[i][1]) - 4 * p;
            drawRows(c, cfg.poop, x, y, p, 255);
        }
    }

    private void drawEgg(Canvas c, long up, long now) {
        long left = pet.hatchIn(now);
        long ta = up - animAt;
        int dx = 0;
        if ((anim == Pet.ANIM_HEARTS && ta < 700) || left < 10_000) dx = (up / 120) % 2 == 0 ? -1 : 1;
        else if ((up / 700) % 5 == 0) dx = 1;
        if (anim != Pet.ANIM_NONE && ta > 700) anim = Pet.ANIM_NONE;
        drawShadow(c, X(0.5), petTop() + 16 * px);
        drawRows(c, cfg.egg, X(0.5) - 8 * px + dx * px, petTop(), px, 255);
        long s = (left + 999) / 1000;
        String t = String.format(Locale.US, "Chocando… %d:%02d", s / 60, s % 60);
        text(c, t, X(0.5), petTop() + 16 * px + S * 0.07f, (float) (cfg.nameSize * S), 0xCCFFFFFF);
    }

    private void drawDead(Canvas c, long up) {
        float dy = (float) Math.sin(up / 700.0) * px * 1.5f;
        drawRows(c, cfg.ghost, X(0.5) - 8 * px, petTop() + dy, px, 255);
        text(c, cfg.name + " virou estrelinha", X(0.5), Y(0.76), (float) (cfg.nameSize * S), 0xDDFFFFFF);
        text(c, "Toque para chocar outro ovo", X(0.5), Y(0.83), (float) (cfg.nameSize * S * 0.85), cfg.accent);
    }

    private void drawButtons(Canvas c, long up, long now) {
        String need = pet.need(now);
        boolean asleep = pet.asleep(now);
        float r = (float) (cfg.buttonRadius * S);
        for (int i = 0; i < cfg.angles.length && i < cfg.actions.length; i++) {
            float bx = buttonX(i), by = buttonY(i);
            boolean hl = highlighted(i, need, asleep);
            fill.setStyle(Paint.Style.FILL);
            fill.setColor(hl ? withAlpha(cfg.accent, 0xD9) : 0x1FFFFFFF);
            c.drawCircle(bx, by, r, fill);
            if (hl) {
                float pulse = (float) ((Math.sin(up / 260.0) + 1) / 2);
                fill.setStyle(Paint.Style.STROKE);
                fill.setStrokeWidth(Math.max(2, S * 0.006f));
                fill.setColor(withAlpha(cfg.accent, (int) (90 + 120 * pulse)));
                c.drawCircle(bx, by, r + S * 0.012f * (0.5f + pulse), fill);
                fill.setStyle(Paint.Style.FILL);
            }
            String icon = cfg.actions[i];
            if (i == 5 && pet.napping) icon = "☀️";
            int alpha = asleep && i != 5 && !hl ? 0x70 : 0xFF;
            text(c, icon, bx, by, (float) (cfg.iconSize * S), withAlpha(0xFFFFFFFF, alpha));
        }
    }

    private boolean highlighted(int i, String need, boolean asleep) {
        switch (i) {
            case 0: return pet.hunger < 35;
            case 2: return pet.happy < 35 && !pet.sick && !asleep;
            case 3: return pet.poops > 0 || pet.hygiene < 40;
            case 4: return pet.sick;
            case 5: return "tired".equals(need);
            default: return false;
        }
    }

    private void drawBubble(Canvas c, long up) {
        if (bubble == null || up > bubbleUntil) return;
        float size = (float) (cfg.bubbleSize * S);
        txt.setTextSize(size);
        float w = txt.measureText(bubble) + S * 0.07f;
        float h = size * 1.75f;
        float cx = X(0.5), cy = Y(cfg.bubbleY);
        rf.set(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
        fill.setStyle(Paint.Style.FILL);
        fill.setColor(0xF2FFFFFF);
        c.drawRoundRect(rf, h / 2, h / 2, fill);
        text(c, bubble, cx, cy, size, 0xFF1C1820);
    }

    private void drawStats(Canvas c, long now, int stage) {
        fill.setStyle(Paint.Style.FILL);
        fill.setColor(0xEB05070C);
        c.drawRect(0, 0, getWidth(), getHeight(), fill);
        text(c, cfg.name, X(0.5), Y(0.17), S * 0.062f, 0xFFFFFFFF);
        String sub = pet.dead ? "estrelinha" : STAGE_NAMES[stage] + (pet.born != 0 ? " · " + pet.age(now) : "");
        text(c, sub, X(0.5), Y(0.235), S * 0.04f, 0xA6FFFFFF);
        double[] v = {pet.hunger, pet.happy, pet.energy, pet.hygiene, pet.health};
        float size = S * 0.04f;
        float barL = X(0.42), barR = X(0.80), bh = S * 0.026f;
        for (int i = 0; i < v.length; i++) {
            float y = Y(0.33 + i * 0.085);
            txt.setTextAlign(Paint.Align.LEFT);
            txt.setTextSize(size);
            txt.setColor(0xD9FFFFFF);
            c.drawText(STAT_NAMES[i], X(0.19), y + size * 0.36f, txt);
            txt.setTextAlign(Paint.Align.CENTER);
            rf.set(barL, y - bh / 2, barR, y + bh / 2);
            fill.setColor(0x26FFFFFF);
            c.drawRoundRect(rf, bh / 2, bh / 2, fill);
            float val = (float) Math.max(0, Math.min(100, v[i]));
            if (val > 0) {
                rf.set(barL, y - bh / 2, barL + Math.max(bh, (barR - barL) * val / 100f), y + bh / 2);
                fill.setColor(val > 60 ? 0xFF3DDC84 : val > 30 ? 0xFFF5B942 : 0xFFFF6363);
                c.drawRoundRect(rf, bh / 2, bh / 2, fill);
            }
        }
        String need = pet.need(now);
        String status;
        if (stage == Pet.EGG) status = "Ainda no ovo";
        else if (need == null) status = "Tudo bem! 😊";
        else status = pet.needShort(need);
        text(c, status, X(0.5), Y(0.77), S * 0.042f, 0xFFFFFFFF);
        text(c, "toque para voltar", X(0.5), Y(0.84), S * 0.034f, 0x80FFFFFF);
    }

    private void drawGameHints(Canvas c, long up) {
        if (gPhase == G_ASK) {
            text(c, "Pra que lado?", X(0.5), Y(cfg.bubbleY), (float) (cfg.bubbleSize * S), 0xFFFFFFFF);
            int a = (int) (150 + 100 * (Math.sin(up / 240.0) + 1) / 2);
            text(c, "◀", X(0.15), Y(cfg.petY), S * 0.085f, withAlpha(cfg.accent, a));
            text(c, "▶", X(0.85), Y(cfg.petY), S * 0.085f, withAlpha(cfg.accent, a));
        }
        String r = "Rodada " + Math.min(gRound, ROUNDS) + "/" + ROUNDS + "   ✓ " + gWins;
        text(c, r, X(0.5), Y(0.8), S * 0.042f, 0xCCFFFFFF);
    }

    /* ------------------------------------------------------------------ */
    /* Pixel helpers                                                       */
    /* ------------------------------------------------------------------ */
    private void compose(String[] body, int[] at, String[] face, int look, boolean flip) {
        for (int y = 0; y < 16; y++) {
            String r = body[y];
            for (int x = 0; x < 16; x++) grid[y][x] = x < r.length() ? r.charAt(x) : '.';
        }
        if (face != null) {
            for (int y = 0; y < face.length; y++) {
                int gy = at[1] + y;
                if (gy < 0 || gy >= 16) continue;
                String r = face[y];
                for (int x = 0; x < r.length(); x++) {
                    char ch = r.charAt(x);
                    int gx = at[0] + x + look;
                    if (ch != '.' && gx >= 0 && gx < 16) grid[gy][gx] = ch;
                }
            }
        }
        if (flip) {
            for (int y = 0; y < 16; y++) {
                for (int x = 0; x < 8; x++) {
                    char t = grid[y][x];
                    grid[y][x] = grid[y][15 - x];
                    grid[y][15 - x] = t;
                }
            }
        }
    }

    private void drawGrid(Canvas c, float x0, float y0, int p, int alpha) {
        for (int y = 0; y < 16; y++) {
            for (int x = 0; x < 16; x++) {
                char ch = grid[y][x];
                if (ch == '.' || ch >= 128) continue;
                pix.setColor(cfg.palette[ch]);
                pix.setAlpha(alpha);
                c.drawRect(x0 + x * p, y0 + y * p, x0 + (x + 1) * p, y0 + (y + 1) * p, pix);
            }
        }
    }

    private void drawRows(Canvas c, String[] rows, float x0, float y0, int p, int alpha) {
        for (int y = 0; y < rows.length; y++) {
            String r = rows[y];
            for (int x = 0; x < r.length(); x++) {
                char ch = r.charAt(x);
                if (ch == '.' || ch >= 128) continue;
                pix.setColor(cfg.palette[ch]);
                pix.setAlpha(alpha);
                c.drawRect(x0 + x * p, y0 + y * p, x0 + (x + 1) * p, y0 + (y + 1) * p, pix);
            }
        }
    }

    private void drawShadow(Canvas c, float cx, float y) {
        fill.setStyle(Paint.Style.FILL);
        fill.setColor(0x47000000);
        rf.set(cx - 5.5f * px, y - 0.7f * px, cx + 5.5f * px, y + 0.9f * px);
        c.drawOval(rf, fill);
    }

    private void text(Canvas c, String s, float x, float y, float size, int color) {
        txt.setTextSize(size);
        txt.setColor(color);
        c.drawText(s, x, y + size * 0.36f, txt);
    }

    private float buttonX(int i) {
        return (float) (X(0.5) + Math.cos(Math.toRadians(cfg.angles[i])) * cfg.ring * S);
    }

    private float buttonY(int i) {
        return (float) (Y(0.5) + Math.sin(Math.toRadians(cfg.angles[i])) * cfg.ring * S);
    }

    private static int withAlpha(int color, int a) {
        return (color & 0x00FFFFFF) | (Math.max(0, Math.min(255, a)) << 24);
    }

    private static int mix(int a, int b, float t) {
        int r = (int) (Color.red(a) + (Color.red(b) - Color.red(a)) * t);
        int g = (int) (Color.green(a) + (Color.green(b) - Color.green(a)) * t);
        int bl = (int) (Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t);
        return Color.rgb(r, g, bl);
    }

    private static long animDuration(int a) {
        switch (a) {
            case Pet.ANIM_EAT: return 2400;
            case Pet.ANIM_SNACK: return 2000;
            case Pet.ANIM_CLEAN: return 1600;
            case Pet.ANIM_MED: return 1500;
            case Pet.ANIM_NO: return 1100;
            default: return 1300;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */
    private void say(String s, long ms, long up) {
        bubble = s;
        bubbleUntil = up + ms;
    }

    private void react(Pet.Reaction r, long up) {
        if (r.text != null) say(r.text, 1800, up);
        if (r.anim != Pet.ANIM_NONE && r.anim != Pet.ANIM_GAME) {
            anim = r.anim;
            animAt = up;
        }
    }

    private void stepGame(long up, long now) {
        if (gPhase == G_REVEAL && up - gAt > 1000) {
            gRound++;
            if (gRound > ROUNDS) {
                mode = MODE_MAIN;
                pet.advance(now);
                react(pet.finishGame(gWins, ROUNDS), up);
                pet.save();
                host.vibrate(gWins * 2 > ROUNDS ? 80 : 30);
            } else {
                gPhase = G_ASK;
            }
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = e.getX();
                downY = e.getY();
                return true;
            case MotionEvent.ACTION_UP:
                if (Math.hypot(e.getX() - downX, e.getY() - downY) < S * 0.06) {
                    tap(e.getX(), e.getY());
                    performClick();
                }
                return true;
            default:
                return super.onTouchEvent(e);
        }
    }

    @Override
    public boolean performClick() {
        super.performClick();
        return true;
    }

    private void tap(float x, float y) {
        long now = System.currentTimeMillis();
        long up = SystemClock.uptimeMillis();
        pet.advance(now);
        if (pet.dead) {
            pet.reset(now);
            pet.save();
            mode = MODE_MAIN;
            lastStage = Pet.EGG;
            say("Um ovo novo!", 2000, up);
            host.vibrate(30);
            invalidate();
            return;
        }
        if (mode == MODE_STATS) { mode = MODE_MAIN; invalidate(); return; }
        if (mode == MODE_GAME) {
            if (gPhase == G_ASK) {
                int guess = x < X(0.5) ? 0 : 1;
                gAnswer = rnd.nextInt(2);
                boolean win = guess == gAnswer;
                if (win) gWins++;
                gPhase = G_REVEAL;
                gAt = up;
                say(win ? "Acertou!" : "Errou!", 900, up);
                host.vibrate(win ? 40 : 15);
            }
            invalidate();
            return;
        }
        if ((y - oy) / S < cfg.topTapLimit) {
            mode = MODE_STATS;
            host.vibrate(15);
            invalidate();
            return;
        }
        int stage = pet.stage(now);
        if (stage == Pet.EGG) {
            anim = Pet.ANIM_HEARTS;
            animAt = up;
            host.vibrate(15);
            invalidate();
            return;
        }
        Pet.Reaction r = null;
        switch (buttonAt(x, y)) {
            case 0: r = pet.feed(now); break;
            case 1: r = pet.snack(now); break;
            case 2: r = pet.canPlay(now); break;
            case 3: r = pet.clean(now); break;
            case 4: r = pet.medicine(now); break;
            case 5: r = pet.toggleSleep(now); break;
            default:
                if (Math.abs(x - X(0.5)) < 7 * px && Math.abs(y - Y(cfg.petY)) < 8 * px) r = pet.pat(now);
        }
        if (r == null) return;
        if (r.anim == Pet.ANIM_GAME) {
            mode = MODE_GAME;
            gPhase = G_ASK;
            gRound = 1;
            gWins = 0;
            bubble = null;
            anim = Pet.ANIM_NONE;
        } else {
            react(r, up);
        }
        pet.save();
        host.vibrate(r.anim == Pet.ANIM_NO ? 60 : 25);
        invalidate();
    }

    private int buttonAt(float x, float y) {
        float r = (float) (cfg.buttonRadius * S * 1.25);
        for (int i = 0; i < cfg.angles.length; i++) {
            if (Math.hypot(x - buttonX(i), y - buttonY(i)) <= r) return i;
        }
        return -1;
    }
}
