package com.pixelpets.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 把单页宠物养成应用装进 WebView。
 * 页面与素材全部打包在 assets/www 下，断网也能玩，存档走 localStorage。
 * 另外通过系统计步传感器读取“今日步数”，暴露给页面换取代币。
 */
public class MainActivity extends Activity {
    private WebView web;
    private SensorManager sensorManager;
    private Sensor stepSensor;
    private volatile float latestTotal = -1f;
    private long lastPersistAt = 0L;

    private final SensorEventListener stepListener = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent event) {
            if (event.values != null && event.values.length > 0) {
                latestTotal = event.values[0];
                long now = SystemClock.elapsedRealtime();
                if (now - lastPersistAt >= 5000L) {
                    lastPersistAt = now;
                    getSharedPreferences("pixelpets_steps", Context.MODE_PRIVATE).edit()
                        .putFloat("lastTotal", latestTotal)
                        .putLong("lastElapsed", now)
                        .putLong("lastAt", System.currentTimeMillis())
                        .apply();
                }
            }
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) { }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window win = getWindow();
        win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        win.setStatusBarColor(Color.WHITE);
        win.setNavigationBarColor(Color.WHITE);
        int vis = win.getDecorView().getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= 23) {
            vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= 27) {
            vis |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        win.getDecorView().setSystemUiVisibility(vis);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setBackgroundColor(Color.WHITE);
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new StepBridge(), "StepBridge");

        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");

        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        }
        restoreLastTotal();
        askStepPermission();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (sensorManager != null && stepSensor != null && hasStepPermission()) {
            sensorManager.registerListener(stepListener, stepSensor, SensorManager.SENSOR_DELAY_NORMAL);
        }
    }

    @Override
    protected void onPause() {
        if (sensorManager != null) {
            sensorManager.unregisterListener(stepListener);
        }
        super.onPause();
    }

    /** 返回键：先让页面关掉自己的弹窗，页面不需要再退出应用。 */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
            "(function(){try{return window.__back&&window.__back()?'1':'0'}catch(e){return '0'}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (!"\"1\"".equals(value)) {
                        finish();
                    }
                }
            });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private boolean hasStepPermission() {
        if (Build.VERSION.SDK_INT < 29) return true;
        return checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
    }

    private void askStepPermission() {
        if (Build.VERSION.SDK_INT >= 29 && stepSensor != null && !hasStepPermission()) {
            requestPermissions(new String[]{Manifest.permission.ACTIVITY_RECOGNITION}, 1);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == 1 && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            if (sensorManager != null && stepSensor != null) {
                sensorManager.registerListener(stepListener, stepSensor, SensorManager.SENSOR_DELAY_NORMAL);
            }
        }
    }

    /**
     * 刚启动时传感器还没有回调，先用上次保存的累计值，
     * 避免页面先显示 0 步、等到走一步才跳回真实数字。
     */
    private void restoreLastTotal() {
        if (latestTotal >= 0f) return;
        SharedPreferences sp = getSharedPreferences("pixelpets_steps", Context.MODE_PRIVATE);
        long savedElapsed = sp.getLong("lastElapsed", -1L);
        if (savedElapsed < 0L) return;
        if (SystemClock.elapsedRealtime() < savedElapsed) return;
        String today = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date());
        if (!today.equals(sp.getString("day", ""))) return;
        latestTotal = sp.getFloat("lastTotal", -1f);
    }

    /**
     * 把传感器累计步数换算成“今天走了多少步”：
     * 记录当天起点，跨天或重启后自动校正。
     */
    private int computeTodaySteps(float total) {
        SharedPreferences sp = getSharedPreferences("pixelpets_steps", Context.MODE_PRIVATE);
        String day = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date());
        String savedDay = sp.getString("day", "");
        float start = sp.getFloat("start", -1f);
        int carry = sp.getInt("carry", 0);
        int today = sp.getInt("today", 0);

        if (!day.equals(savedDay) || start < 0f) {
            start = total;
            carry = 0;
            today = 0;
        } else if (total < start) {
            /* 手机重启后累计值会归零，把之前走的部分带上 */
            carry = today;
            start = total;
        }

        today = carry + (int) Math.max(0f, total - start);
        sp.edit().putString("day", day).putFloat("start", start)
                .putInt("carry", carry).putInt("today", today).apply();
        return today;
    }

    /** 页面通过 window.StepBridge 调用 */
    public class StepBridge {
        @JavascriptInterface
        public int todaySteps() {
            if (stepSensor == null) return -1;
            if (!hasStepPermission()) return -1;
            float total = latestTotal;
            if (total < 0f) return -1;
            return computeTodaySteps(total);
        }

        @JavascriptInterface
        public void requestPermission() {
            MainActivity.this.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    askStepPermission();
                }
            });
        }
    }
}
