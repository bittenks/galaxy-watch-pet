package com.bittenks.watchpet;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.format.DateFormat;

public class MainActivity extends Activity implements PetView.Host {
    /** True while the screen is in front; the background receiver then leaves the state alone. */
    static volatile boolean visible;

    private static final String NOTIFICATION_PERMISSION = "android.permission.POST_NOTIFICATIONS";

    private Pet pet;
    private PetView view;
    private Vibrator vibrator;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        PetConfig cfg = PetConfig.get(this);
        pet = new Pet(this, cfg);
        view = new PetView(this, cfg, pet, this);
        setContentView(view);
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        PetReceiver.schedule(this);
        askNotificationPermission(cfg);
    }

    private void askNotificationPermission(PetConfig cfg) {
        if (!cfg.notifications || Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(NOTIFICATION_PERMISSION) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences sp = getSharedPreferences("app", MODE_PRIVATE);
        if (sp.getBoolean("askedNotifications", false)) return;
        sp.edit().putBoolean("askedNotifications", true).apply();
        requestPermissions(new String[] {NOTIFICATION_PERMISSION}, 1);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        pet.load();
        pet.advance(System.currentTimeMillis());
        pet.save();
        view.setUse24h(DateFormat.is24HourFormat(this));
        view.setRunning(true);
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(PetReceiver.NOTIFICATION_ID);
    }

    @Override
    protected void onPause() {
        view.setRunning(false);
        pet.advance(System.currentTimeMillis());
        pet.save();
        visible = false;
        super.onPause();
    }

    @Override
    public void vibrate(int ms) {
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            vibrator.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        } catch (RuntimeException ignored) {
            // Some watches restrict vibration in theater/bedtime mode.
        }
    }
}
