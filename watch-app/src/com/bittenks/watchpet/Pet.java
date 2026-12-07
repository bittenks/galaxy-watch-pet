package com.bittenks.watchpet;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Calendar;
import java.util.Random;

/**
 * Pet state and simulation. The state is advanced minute by minute from the
 * last saved timestamp, so the pet keeps living while the app is closed.
 * All stats go from 0 (bad) to 100 (good); "hunger" 100 means full.
 */
final class Pet {
    static final int EGG = 0, BABY = 1, CHILD = 2, ADULT = 3;

    static final int ANIM_NONE = 0, ANIM_EAT = 1, ANIM_SNACK = 2, ANIM_HEARTS = 3,
            ANIM_CLEAN = 4, ANIM_MED = 5, ANIM_NO = 6, ANIM_SLEEP = 7, ANIM_WAKE = 8, ANIM_GAME = 9;

    /** Result of a user action: which animation to play and what the pet says. */
    static final class Reaction {
        final int anim;
        final String text;
        Reaction(int anim, String text) { this.anim = anim; this.text = text; }
    }

    private static final long MINUTE = 60_000L;
    private static final long HOUR = 3_600_000L;
    private static final long MAX_CATCH_UP = 14L * 24 * HOUR;

    private final PetConfig cfg;
    private final SharedPreferences sp;
    private final Random rnd = new Random();
    private final Calendar cal = Calendar.getInstance();

    long eggStart, born, lastUpdate, deathTime, lastPet;
    double hunger, happy, energy, hygiene, health, poopTimer, zeroHealthHours;
    int poops;
    boolean sick, napping, dead;
    long lastNotify;
    String lastReason = "";

    Pet(Context ctx, PetConfig cfg) {
        this.cfg = cfg;
        this.sp = ctx.getApplicationContext().getSharedPreferences("pet", Context.MODE_PRIVATE);
        load();
    }

    /* ------------------------------------------------------------------ */
    /* Persistence                                                         */
    /* ------------------------------------------------------------------ */
    void load() {
        if (!sp.contains("eggStart")) {
            reset(System.currentTimeMillis());
            save();
            return;
        }
        eggStart = sp.getLong("eggStart", 0);
        born = sp.getLong("born", 0);
        lastUpdate = sp.getLong("lastUpdate", System.currentTimeMillis());
        deathTime = sp.getLong("deathTime", 0);
        hunger = sp.getFloat("hunger", 70);
        happy = sp.getFloat("happy", 70);
        energy = sp.getFloat("energy", 100);
        hygiene = sp.getFloat("hygiene", 100);
        health = sp.getFloat("health", 100);
        poopTimer = sp.getFloat("poopTimer", 0);
        zeroHealthHours = sp.getFloat("zeroHealthHours", 0);
        poops = sp.getInt("poops", 0);
        sick = sp.getBoolean("sick", false);
        napping = sp.getBoolean("napping", false);
        dead = sp.getBoolean("dead", false);
        lastNotify = sp.getLong("lastNotify", 0);
        lastReason = sp.getString("lastReason", "");
    }

    void save() {
        sp.edit()
                .putLong("eggStart", eggStart).putLong("born", born).putLong("lastUpdate", lastUpdate)
                .putLong("deathTime", deathTime)
                .putFloat("hunger", (float) hunger).putFloat("happy", (float) happy)
                .putFloat("energy", (float) energy).putFloat("hygiene", (float) hygiene)
                .putFloat("health", (float) health).putFloat("poopTimer", (float) poopTimer)
                .putFloat("zeroHealthHours", (float) zeroHealthHours)
                .putInt("poops", poops).putBoolean("sick", sick).putBoolean("napping", napping)
                .putBoolean("dead", dead)
                .putLong("lastNotify", lastNotify).putString("lastReason", lastReason)
                .apply();
    }

    void reset(long now) {
        eggStart = now;
        born = 0;
        lastUpdate = now;
        deathTime = 0;
        hunger = 70;
        happy = 70;
        energy = 100;
        hygiene = 100;
        health = 100;
        poopTimer = 0;
        zeroHealthHours = 0;
        poops = 0;
        sick = false;
        napping = false;
        dead = false;
        lastReason = "";
    }

    /* ------------------------------------------------------------------ */
    /* Queries                                                             */
    /* ------------------------------------------------------------------ */
    int stage(long now) {
        if (born == 0) return EGG;
        double h = (now - born) / (double) HOUR;
        if (h < cfg.stageHours[0]) return BABY;
        if (h < cfg.stageHours[1]) return CHILD;
        return ADULT;
    }

    long hatchIn(long now) {
        return Math.max(0, eggStart + cfg.hatchMs - now);
    }

    boolean night(long t) {
        int s = cfg.sleepStart, e = cfg.sleepEnd;
        if (s == e) return false;
        cal.setTimeInMillis(t);
        int h = cal.get(Calendar.HOUR_OF_DAY);
        return s > e ? (h >= s || h < e) : (h >= s && h < e);
    }

    boolean asleep(long now) {
        return !dead && born != 0 && (napping || night(now));
    }

    String age(long now) {
        if (born == 0) return "";
        long m = Math.max(0, (now - born) / MINUTE);
        if (m < 60) return m + " min";
        long h = m / 60;
        if (h < 48) return h + " h";
        return (h / 24) + " dias";
    }

    /** Most urgent need, or null when everything is fine. Used for notifications and highlights. */
    String need(long now) {
        if (dead) return "dead";
        if (born == 0) return null;
        if (sick) return "sick";
        if (hunger < 25) return "hungry";
        if (poops >= 2 || hygiene < 30) return "dirty";
        if (happy < 20) return "bored";
        if (energy < 15 && !asleep(now)) return "tired";
        return null;
    }

    String needText(String reason) {
        switch (reason) {
            case "dead": return cfg.name + " virou estrelinha.";
            case "sick": return cfg.name + " está doente! 💊";
            case "hungry": return cfg.name + " está com fome! 🍙";
            case "dirty": return cfg.name + " precisa de um banho! 🧽";
            case "bored": return cfg.name + " quer brincar! 🎾";
            case "tired": return cfg.name + " está com sono. 💤";
            default: return cfg.name + " sente sua falta.";
        }
    }

    String needShort(String reason) {
        switch (reason) {
            case "sick": return "Está doente 💊";
            case "hungry": return "Está com fome 🍙";
            case "dirty": return "Precisa de banho 🧽";
            case "bored": return "Quer brincar 🎾";
            case "tired": return "Está com sono 💤";
            default: return "";
        }
    }

    /* ------------------------------------------------------------------ */
    /* Simulation                                                          */
    /* ------------------------------------------------------------------ */
    void advance(long now) {
        if (now < lastUpdate) { lastUpdate = now; return; } // clock moved back
        if (dead) { lastUpdate = now; return; }
        if (born == 0) {
            if (now - eggStart < cfg.hatchMs) { lastUpdate = now; return; }
            born = eggStart + cfg.hatchMs;
            lastUpdate = Math.max(lastUpdate, born);
        }
        long t = Math.max(lastUpdate, now - MAX_CATCH_UP);
        while (t + MINUTE <= now && !dead) {
            t += MINUTE;
            step(1.0 / 60.0, t);
        }
        lastUpdate = dead ? now : t;
    }

    private void step(double dt, long t) {
        double m = cfg.difficulty;
        boolean asleep = napping || night(t);

        hunger -= (asleep ? 2.0 : 8.0) * m * dt;
        happy -= ((asleep ? 1.0 : 6.0) * m + (sick ? 3.0 : 0) + poops * 1.5 * m) * dt;
        energy += asleep ? 14.0 * dt : -6.0 * m * dt;
        hygiene -= (2.0 + poops * 4.0) * m * dt;

        if (!asleep) {
            poopTimer += dt;
            if (poopTimer >= 3.0 / m) {
                poopTimer = 0;
                if (poops < 4) poops++;
            }
        }

        if (!sick) {
            double risk = 0; // chance per hour
            if (poops >= 3) risk += 0.25;
            if (hygiene < 20) risk += 0.2;
            if (hunger < 10) risk += 0.15;
            if (risk > 0 && rnd.nextDouble() < risk * m * dt) sick = true;
        }

        int bad = (hunger < 15 ? 1 : 0) + (hygiene < 15 ? 1 : 0) + (happy < 10 ? 1 : 0) + (sick ? 2 : 0);
        if (bad > 0) health -= 3.0 * bad * m * dt;
        else if (hunger > 40 && hygiene > 40) health += 5.0 * dt;

        if (napping && energy >= 100) napping = false;
        if (!asleep && energy <= 0) napping = true;

        clampAll();

        if (health <= 0) {
            if (cfg.allowDeath) {
                zeroHealthHours += dt;
                if (zeroHealthHours >= 8) { dead = true; deathTime = t; }
            }
        } else {
            zeroHealthHours = 0;
        }
    }

    private void clampAll() {
        hunger = c(hunger);
        happy = c(happy);
        energy = c(energy);
        hygiene = c(hygiene);
        health = c(health);
    }

    private static double c(double v) { return v < 0 ? 0 : (v > 100 ? 100 : v); }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */
    private Reaction sleeping(long now) {
        return night(now) && !napping ? new Reaction(ANIM_NONE, "Zzz… é noite") : new Reaction(ANIM_NONE, "Zzz…");
    }

    Reaction feed(long now) {
        if (asleep(now)) return sleeping(now);
        if (hunger >= 95) { happy -= 3; clampAll(); return new Reaction(ANIM_NO, "Estou cheio!"); }
        hunger += 30;
        happy += 2;
        poopTimer += 0.4;
        clampAll();
        return new Reaction(ANIM_EAT, "Hmm, delícia!");
    }

    Reaction snack(long now) {
        if (asleep(now)) return sleeping(now);
        hunger += 8;
        happy += 15;
        health -= 2;
        poopTimer += 0.2;
        clampAll();
        return new Reaction(ANIM_SNACK, "Docinho!");
    }

    /** Checks whether the pet accepts playing; the game itself runs in PetView. */
    Reaction canPlay(long now) {
        if (asleep(now)) return sleeping(now);
        if (sick) return new Reaction(ANIM_NO, "Não estou bem…");
        if (energy < 15) return new Reaction(ANIM_NO, "Muito cansado…");
        return new Reaction(ANIM_GAME, null);
    }

    Reaction finishGame(int wins, int rounds) {
        happy += 6 + 5 * wins;
        energy -= 10;
        hunger -= 6;
        clampAll();
        String t = wins + " de " + rounds + (wins * 2 > rounds ? "! 🎉" : "");
        return new Reaction(wins * 2 > rounds ? ANIM_HEARTS : ANIM_NONE, t);
    }

    Reaction clean(long now) {
        if (poops == 0 && hygiene > 90) return new Reaction(ANIM_NONE, "Já está limpinho!");
        poops = 0;
        hygiene = 100;
        happy += 3;
        clampAll();
        return new Reaction(ANIM_CLEAN, "Que cheiroso!");
    }

    Reaction medicine(long now) {
        if (!sick) { happy -= 5; clampAll(); return new Reaction(ANIM_NO, "Não preciso!"); }
        sick = false;
        health += 15;
        happy -= 3;
        clampAll();
        return new Reaction(ANIM_MED, "Melhorou!");
    }

    Reaction toggleSleep(long now) {
        if (napping) { napping = false; return new Reaction(ANIM_WAKE, night(now) ? "Ainda é noite…" : "Bom dia!"); }
        if (night(now)) return new Reaction(ANIM_NONE, "Zzz… acordo às " + cfg.sleepEnd + " h");
        if (energy > 85) return new Reaction(ANIM_NO, "Não estou com sono!");
        napping = true;
        return new Reaction(ANIM_SLEEP, "Boa soneca…");
    }

    Reaction pat(long now) {
        if (asleep(now)) return new Reaction(ANIM_NONE, "Zzz…");
        if (now - lastPet > 8000) {
            happy += 4;
            clampAll();
            lastPet = now;
        }
        return new Reaction(ANIM_HEARTS, null);
    }
}
