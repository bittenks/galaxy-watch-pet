package com.bittenks.watchpet;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Wakes up about every 30 minutes (inexact, battery friendly), advances the
 * pet and posts a notification when it needs attention. Also re-arms the
 * alarm after a reboot or an app update.
 */
public class PetReceiver extends BroadcastReceiver {
    static final String ACTION_TICK = "com.bittenks.watchpet.TICK";
    static final int NOTIFICATION_ID = 1;
    private static final String CHANNEL = "pet";
    private static final long REPEAT_SAME = 3L * 3_600_000L;
    private static final long REPEAT_OTHER = 45L * 60_000L;

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            schedule(ctx);
            return;
        }
        if (!ACTION_TICK.equals(action) || MainActivity.visible) return;

        PetConfig cfg = PetConfig.get(ctx);
        Pet pet = new Pet(ctx, cfg);
        long now = System.currentTimeMillis();
        pet.advance(now);
        String reason = pet.need(now);
        if (cfg.notifications && reason != null && (!pet.night(now) || "dead".equals(reason))) {
            long since = now - pet.lastNotify;
            boolean urgent = "sick".equals(reason) && !"sick".equals(pet.lastReason);
            boolean due = reason.equals(pet.lastReason) ? since > REPEAT_SAME : (since > REPEAT_OTHER || urgent);
            if ("dead".equals(reason) && "dead".equals(pet.lastReason)) due = false;
            if (due && notify(ctx, cfg, pet.needText(reason))) {
                pet.lastNotify = now;
                pet.lastReason = reason;
            }
        } else if (reason == null) {
            pet.lastReason = "";
        }
        pet.save();
    }

    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(ctx, PetReceiver.class).setAction(ACTION_TICK);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + AlarmManager.INTERVAL_HALF_HOUR,
                AlarmManager.INTERVAL_HALF_HOUR, pi);
    }

    private static boolean notify(Context ctx, PetConfig cfg, String text) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Avisos do bichinho", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Fome, sujeira, doença e outras necessidades");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(ctx, 2, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(ctx.getApplicationInfo().icon)
                .setContentTitle(cfg.name)
                .setContentText(text)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .build();
        nm.notify(NOTIFICATION_ID, n);
        return true;
    }
}
