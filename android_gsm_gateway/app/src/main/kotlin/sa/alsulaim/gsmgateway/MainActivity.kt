package sa.alsulaim.gsmgateway

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.telecom.TelecomManager
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : Activity() {

    companion object {
        @Volatile
        var activeInstance: MainActivity? = null
    }

    private val ioPool = Executors.newSingleThreadExecutor()
    private var previewTts: TextToSpeech? = null
    private lateinit var statusPill: TextView
    private lateinit var permCheckView: TextView
    private lateinit var dialerCheckView: TextView
    private lateinit var modeStatusView: TextView
    private lateinit var modeBridgeBtn: Button
    private lateinit var modeSpeakerBtn: Button
    private lateinit var modeWiredBtn: Button
    private lateinit var modeRootBtn: Button
    private lateinit var simInput: EditText
    private lateinit var pairingCodeInput: EditText
    private lateinit var toggleSvcBtn: Button
    private lateinit var logsView: TextView

    private val uiRefreshListener: () -> Unit = { refreshStatusLabels() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.layoutDirection = View.LAYOUT_DIRECTION_RTL
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.parseColor("#F3F3F3")

        previewTts = TextToSpeech(applicationContext) { st ->
            if (st == TextToSpeech.SUCCESS) {
                val res = previewTts?.setLanguage(Locale("ar", "SA"))
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    previewTts?.setLanguage(Locale("ar"))
                }
            }
        }

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F3F3F3"))
            isFillViewport = true
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = dp(18)
            setPadding(pad, pad, pad, pad)
        }

        // Header Card
        val headerCard = makeCard().apply {
            statusPill = TextView(this@MainActivity).apply {
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
                background = pillBg("#141414")
                setPadding(dp(14), dp(6), dp(14), dp(6))
            }
            addView(statusPill, wrapParams(bottomMargin = dp(10)))

            addView(TextView(this@MainActivity).apply {
                text = "مقسم السليم الذكي — نسخة شاملة مع جسر صوت فارس للعميل (v1.6)"
                textSize = 16f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#141414"))
            })

            addView(TextView(this@MainActivity).apply {
                text = "يعمل على أي جهاز أندرويد بجانبه تطبيق الهاتف الأصلي دون الحاجة لتغييره: يلتقط الرنين ويفتح الخط تلقائيا عبر (ANSWER_PHONE_CALLS) ويتحدث بصوت نورة وفارس."
                textSize = 12f
                setTextColor(Color.parseColor("#707070"))
                setPadding(0, dp(6), 0, 0)
            })
        }
        root.addView(headerCard, matchWrapParams(bottomMargin = dp(14)))

        // Step 1 Card: Separate Non-Colliding Permission Buttons!
        val permCard = makeCard().apply {
            addView(sectionTitle("1. منح الصلاحيات بالترتيب (اضغط كل زر بمفرده)"))

            permCheckView = TextView(this@MainActivity).apply {
                textSize = 12f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#141414"))
                setPadding(0, dp(4), 0, dp(4))
            }
            addView(permCheckView)

            dialerCheckView = TextView(this@MainActivity).apply {
                textSize = 12f
                setTextColor(Color.parseColor("#707070"))
                setPadding(0, 0, 0, dp(10))
            }
            addView(dialerCheckView)

            addView(makeButton("الخطوة الأساسية: منح أذونات الرد التلقائي والميكروفون (كافية للتشغيل!)", primary = true) {
                requestRuntimePermissionsOnly()
            }, matchWrapParams(bottomMargin = dp(8)))

            addView(makeButton("السماح بالظهور فوق التطبيقات (مهم لإجراء الاتصال والشاشة بالخلفية)", primary = true) {
                requestOverlayPermission()
            }, matchWrapParams(bottomMargin = dp(8)))

            addView(makeButton("فتح إعدادات التطبيق (ثم اضغط النقاط الثلاث أعلى اليسار -> السماح بالإعدادات المقيدة)", primary = false) {
                openAppDetailsSettings()
            }, matchWrapParams(bottomMargin = dp(8)))

            addView(makeButton("اختياري: تعيين كهاتف افتراضي (بعد فك الإعدادات المقيدة)", primary = false) {
                requestDefaultDialerOnly()
            }, matchWrapParams(bottomMargin = dp(8)))

            addView(makeButton("اختبار صوت نورة العربي والبطارية الآن", primary = false) {
                testArabicSpeechAndBattery()
            }, matchWrapParams())
        }
        root.addView(permCard, matchWrapParams(bottomMargin = dp(14)))

        // Step 2 Card: Audio Routing Mode
        val modeCard = makeCard().apply {
            addView(sectionTitle("2. وضع تمرير الصوت أثناء المكالمة"))

            modeStatusView = TextView(this@MainActivity).apply {
                textSize = 12f
                setTextColor(Color.parseColor("#707070"))
                setPadding(0, dp(2), 0, dp(10))
            }
            addView(modeStatusView)

            modeBridgeBtn = makeButton("أ) جسر صوت فارس عبر سماعة الكمبيوتر (الافتراضي بدون روت — يوصل الصوت 100%)", primary = true) {
                GatewayPrefs.setPreferredAudioMode(this@MainActivity, "pc_bridge")
                GatewayPrefs.addLog("تم اختيار وضع: جسر صوت فارس عبر سماعة الكمبيوتر (ضع الهاتف بجانب سماعة الكمبيوتر).")
                KasGatewayForegroundService.triggerImmediateSync()
                refreshStatusLabels()
            }
            addView(modeBridgeBtn, matchWrapParams(bottomMargin = dp(8)))

            modeSpeakerBtn = makeButton("ب) صوت الهاتف الداخلي المباشر (بدون كمبيوتر)", primary = false) {
                GatewayPrefs.setPreferredAudioMode(this@MainActivity, "speaker_noroot")
                GatewayPrefs.addLog("تم اختيار وضع: صوت الهاتف الداخلي المباشر.")
                KasGatewayForegroundService.triggerImmediateSync()
                refreshStatusLabels()
            }
            addView(modeSpeakerBtn, matchWrapParams(bottomMargin = dp(8)))

            modeWiredBtn = makeButton("ج) منفذ وصلة السماعة السلكية (USB-C / AUX Loopback)", primary = false) {
                GatewayPrefs.setPreferredAudioMode(this@MainActivity, "wired_noroot")
                GatewayPrefs.addLog("تم اختيار وضع: منفذ السماعة السلكي.")
                KasGatewayForegroundService.triggerImmediateSync()
                refreshStatusLabels()
            }
            addView(modeWiredBtn, matchWrapParams(bottomMargin = dp(8)))

            modeRootBtn = makeButton("د) وضع الروت الداخلي (للأجهزة المروتة فقط)", primary = false) {
                GatewayPrefs.setPreferredAudioMode(this@MainActivity, "root_hal")
                ioPool.execute {
                    val res = RootIncallAudioRouter.checkRootAndPromoteApp(packageName)
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, res.summaryAr, Toast.LENGTH_LONG).show()
                        refreshStatusLabels()
                    }
                }
            }
            addView(modeRootBtn, matchWrapParams())
        }
        root.addView(modeCard, matchWrapParams(bottomMargin = dp(14)))

        // Step 3 Card: Cloud Pairing (keeps existing secret if already paired!)
        val pairCard = makeCard().apply {
            addView(sectionTitle("3. الربط مع بوابة kas-erp.com (يحتفظ بربطك السابق تلقائيا)"))

            simInput = makeInput("رقم شريحة هذا الهاتف (مثال: 0543389314)").apply {
                setText(GatewayPrefs.getSimPhone(this@MainActivity))
                inputType = InputType.TYPE_CLASS_PHONE
            }
            addView(simInput, matchWrapParams(bottomMargin = dp(8)))

            pairingCodeInput = makeInput("رمز ربط جديد فقط إذا لم يكن مربوطا (GSM-XXXX)").apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            }
            addView(pairingCodeInput, matchWrapParams(bottomMargin = dp(10)))

            addView(makeButton("ربط برمز جديد (إذا لزم)", primary = false) {
                performCloudPairing()
            }, matchWrapParams())
        }
        root.addView(pairCard, matchWrapParams(bottomMargin = dp(14)))

        // Step 4 Card: Restart / Toggle Foreground Service
        val svcCard = makeCard().apply {
            addView(sectionTitle("4. تنشيط مراقب الشريحة في الخلفية (24/7)"))
            toggleSvcBtn = makeButton("إعادة تنشيط مراقب الشريحة الآن", primary = true) {
                restartGatewayService()
            }
            addView(toggleSvcBtn, matchWrapParams())
        }
        root.addView(svcCard, matchWrapParams(bottomMargin = dp(14)))

        // Live Operation Logs Card
        val logCard = makeCard().apply {
            addView(sectionTitle("سجل تشخيص المكالمات الحي"))
            logsView = TextView(this@MainActivity).apply {
                textSize = 11.5f
                typeface = Typeface.MONOSPACE
                setTextColor(Color.parseColor("#141414"))
                setPadding(0, dp(8), 0, 0)
            }
            addView(logsView)
        }
        root.addView(logCard, matchWrapParams())

        scroll.addView(root)
        setContentView(scroll)

        GatewayPrefs.addListener(uiRefreshListener)
        if (GatewayPrefs.isServiceEnabled(this) && hasCoreCallPermissions()) {
            restartGatewayService()
        }
        refreshStatusLabels()
        handleAutoDialIntent(intent)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAutoDialIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        activeInstance = this
        refreshStatusLabels()
    }

    override fun onPause() {
        if (activeInstance === this) {
            activeInstance = null
        }
        super.onPause()
    }

    private fun handleAutoDialIntent(inIntent: Intent?) {
        val target = inIntent?.getStringExtra("kas_auto_dial_phone")?.trim().orEmpty()
        if (target.isNotBlank()) {
            inIntent?.removeExtra("kas_auto_dial_phone")
            executeDirectCallFromActivity(target)
        }
    }

    fun executeDirectCallFromActivity(phoneE164: String) {
        try {
            val uri = Uri.fromParts("tel", phoneE164, null)
            val dialIntent = Intent(Intent.ACTION_CALL, uri)
            startActivity(dialIntent)
            GatewayPrefs.addLog("تم إطلاق مكالمة الشريحة الصادرة بنجاح إلى ($phoneE164).")
        } catch (e: Throwable) {
            GatewayPrefs.currentCallState = "IDLE"
            GatewayPrefs.addLog("فشل إطلاق الاتصال من الشاشة: ${e.message}")
        }
    }

    private fun requestOverlayPermission() {
        if (Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "ميزة الظهور فوق التطبيقات مفعلة بالفعل!", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        } catch (_: Throwable) {
            openAppDetailsSettings()
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (hasCoreCallPermissions()) {
            GatewayPrefs.addLog("[نجاح] تم منح أذونات المكالمات والرد التلقائي والميكروفون — تم تفعيل مراقب الشريحة.")
            restartGatewayService()
        } else {
            GatewayPrefs.addLog("[تنبيه] بعض الأذونات لم تُمنح بعد! إذا منعها النظام بسبب (الإعدادات المقيدة لأندرويد 13+)، افتح إعدادات التطبيق وفك التقييد ثم اضغط الخطوة (أ) مجددا.")
        }
        refreshStatusLabels()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 102) {
            if (isDefaultDialer()) {
                GatewayPrefs.addLog("[نجاح] تم تعيين مقسم السليم كتطبيق الهاتف الافتراضي.")
            } else {
                GatewayPrefs.addLog("[ملاحظة] لم يتغير تطبيق الهاتف الافتراضي؛ سيعمل الرد التلقائي البديل ولكن يُفضل تعيينه من (التطبيقات الافتراضية -> تطبيق الهاتف).")
            }
        }
        refreshStatusLabels()
    }

    override fun onDestroy() {
        GatewayPrefs.removeListener(uiRefreshListener)
        previewTts?.shutdown()
        ioPool.shutdownNow()
        super.onDestroy()
    }

    private fun hasCoreCallPermissions(): Boolean {
        val needed = listOf(
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.ANSWER_PHONE_CALLS,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.RECORD_AUDIO
        )
        return needed.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
    }

    private fun isDefaultDialer(): Boolean {
        val tm = getSystemService(TELECOM_SERVICE) as? TelecomManager
        return tm?.defaultDialerPackage == packageName
    }

    private fun requestRuntimePermissionsOnly() {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.ANSWER_PHONE_CALLS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            perms.add(Manifest.permission.READ_PHONE_NUMBERS)
        }
        if (Build.VERSION.SDK_INT >= 33) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        requestPermissions(perms.toTypedArray(), 101)
    }

    private fun requestDefaultDialerOnly() {
        if (isDefaultDialer()) {
            Toast.makeText(this, "التطبيق معيّن بالفعل كتطبيق الهاتف الافتراضي!", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val rm = getSystemService(RoleManager::class.java)
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_DIALER)) {
                    startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_DIALER), 102)
                    return
                }
            }
            val intent = Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER)
                .putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, packageName)
            startActivityForResult(intent, 102)
        } catch (_: Throwable) {
            startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
        }
    }

    private fun openAppDetailsSettings() {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun testArabicSpeechAndBattery() {
        try {
            val pm = getSystemService(POWER_SERVICE) as? PowerManager
            if (pm != null && !pm.isIgnoringBatteryOptimizations(packageName)) {
                val battIntent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(battIntent)
            }
        } catch (_: Throwable) {
        }

        val sample = "مرحبا بك في مجموعة خالد السليم القابضة، معك المساعدة الذكية نورة، الصوت العربي جاهز لاستقبال المكالمات."
        val res = previewTts?.setLanguage(Locale("ar", "SA"))
        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
            Toast.makeText(this, "يرجى تنزيل الصوت العربي من إعدادات تحويل النص إلى كلام.", Toast.LENGTH_LONG).show()
            try {
                startActivity(Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA))
            } catch (_: Throwable) {
            }
            return
        }
        previewTts?.speak(sample, TextToSpeech.QUEUE_FLUSH, null, "preview-ar")
        GatewayPrefs.addLog("تم اختبار نطق الصوت العربي بنجاح.")
    }

    private fun performCloudPairing() {
        val sim = simInput.text?.toString()?.trim().orEmpty().ifBlank { "0543389314" }
        val code = pairingCodeInput.text?.toString()?.trim().orEmpty().uppercase()
        if (code.isBlank()) {
            Toast.makeText(this, "أدخل رمز الربط الجديد (GSM-XXXX-XXXX).", Toast.LENGTH_SHORT).show()
            return
        }
        GatewayPrefs.setSimPhone(this, sim)
        val origin = GatewayPrefs.getServerOrigin(this)

        ioPool.execute {
            val resp = CloudGatewayApi.postJson(
                "$origin/api/gsm-gateway/pair",
                JSONObject()
                    .put("pairingCode", code)
                    .put("simPhone", sim)
                    .put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
                    .put("chipset", Build.HARDWARE ?: "android")
                    .put("rootGranted", RootIncallAudioRouter.cachedRootGranted)
            )
            runOnUiThread {
                if (resp.optBoolean("ok", false)) {
                    val secret = resp.optString("deviceSecret", "")
                    val comp = resp.optString("companyId", "SAF")
                    val compName = resp.optString("companyNameAr", comp)
                    GatewayPrefs.setDeviceSecret(this, secret)
                    GatewayPrefs.setCompanyId(this, comp)
                    pairingCodeInput.setText("")
                    GatewayPrefs.addLog("تم ربط الهاتف بنجاح مع ($compName) على السحابة.")
                    restartGatewayService()
                    refreshStatusLabels()
                } else {
                    val msg = resp.optString("messageAr", resp.optString("error", "فشل الربط"))
                    Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
                    GatewayPrefs.addLog("فشل الربط: $msg")
                }
            }
        }
    }

    private fun restartGatewayService() {
        GatewayPrefs.setServiceEnabled(this, true)
        val svc = Intent(this, KasGatewayForegroundService::class.java)
        try {
            stopService(svc)
        } catch (_: Throwable) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svc)
        } else {
            startService(svc)
        }
        refreshStatusLabels()
    }

    private fun styleModeButton(btn: Button, active: Boolean) {
        btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#141414"))
        btn.background = if (active) pillBg("#141414") else pillBg("#F3F3F3", strokeHex = "#E0E0E0")
    }

    private fun refreshStatusLabels() {
        val paired = GatewayPrefs.getDeviceSecret(this).isNotBlank()
        val running = GatewayPrefs.isServiceEnabled(this)
        val comp = GatewayPrefs.getCompanyId(this)
        val callSt = GatewayPrefs.currentCallState
        val prefMode = GatewayPrefs.getPreferredAudioMode(this)
        val permsOk = hasCoreCallPermissions()
        val dialerOk = isDefaultDialer()

        statusPill.text = when {
            paired && running -> "متصل بالسحابة ($comp) • الخط: $callSt"
            paired -> "مربوط بالسحابة ($comp) • الخدمة متوقفة"
            else -> "بانتظار إدخال رمز الربط (GSM-XXXX)"
        }

        permCheckView.text = if (permsOk) {
            "[مكتمل] أذونات الهاتف والرد التلقائي والميكروفون: ممنوحة بالكامل"
        } else {
            "[ناقص — سبب عدم الرد!] أذونات الرد على المكالمات غير ممنوحة بعد — اضغط الخطوة (أ) بالأسفل"
        }
        permCheckView.setTextColor(Color.parseColor(if (permsOk) "#146C43" else "#B42318"))

        dialerCheckView.text = if (dialerOk) {
            "[مفعل] تطبيق الهاتف الافتراضي: مقسم السليم"
        } else {
            "[جاهز للعمل بدون تغيير الافتراضي] يعمل الآن بجانب تطبيق هاتف جهازك الأصلي دون الحاجة لتغييره"
        }
        dialerCheckView.setTextColor(Color.parseColor("#146C43"))

        modeStatusView.text = when (prefMode) {
            "pc_bridge" -> "الوضع الحالي: جسر صوت فارس الحي عبر سماعة الكمبيوتر (ضع الهاتف بجانب الكمبيوتر)"
            "wired_noroot" -> "الوضع الحالي: منفذ السماعة السلكي (Loopback بدون روت)"
            "root_hal" -> "الوضع الحالي: حقن الروت الداخلي"
            else -> "الوضع الحالي: صوت الهاتف الداخلي المباشر"
        }

        styleModeButton(modeBridgeBtn, prefMode == "pc_bridge")
        styleModeButton(modeSpeakerBtn, prefMode == "speaker_noroot")
        styleModeButton(modeWiredBtn, prefMode == "wired_noroot")
        styleModeButton(modeRootBtn, prefMode == "root_hal")

        toggleSvcBtn.text = if (running) "إعادة تنشيط مراقب الشريحة الآن (يعمل 24/7)" else "تشغيل مراقب الشريحة الآن"

        val logLines = GatewayPrefs.getLogsSnapshot()
        logsView.text = if (logLines.isEmpty()) {
            "اضغط الخطوة (أ) ثم الخطوة (ب) بالترتيب، ثم جرّب الاتصال بالشريحة."
        } else {
            logLines.joinToString("\n")
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun pillBg(hex: String, radiusDp: Int = 999, strokeHex: String? = null): GradientDrawable =
        GradientDrawable().apply {
            cornerRadius = dp(radiusDp).toFloat()
            setColor(Color.parseColor(hex))
            if (strokeHex != null) {
                setStroke(dp(1), Color.parseColor(strokeHex))
            }
        }

    private fun makeCard(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = pillBg("#FFFFFF", radiusDp = 24, strokeHex = "#E0E0E0")
        val p = dp(18)
        setPadding(p, p, p, p)
    }

    private fun sectionTitle(title: String): TextView = TextView(this).apply {
        text = title
        textSize = 14f
        typeface = Typeface.DEFAULT_BOLD
        setTextColor(Color.parseColor("#141414"))
        setPadding(0, 0, 0, dp(6))
    }

    private fun makeInput(hintText: String): EditText = EditText(this).apply {
        hint = hintText
        textSize = 13f
        setTextColor(Color.parseColor("#141414"))
        setHintTextColor(Color.parseColor("#888888"))
        background = pillBg("#F0F0F0", radiusDp = 16)
        setPadding(dp(14), dp(12), dp(14), dp(12))
    }

    private fun makeButton(label: String, primary: Boolean, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 12f
        typeface = Typeface.DEFAULT_BOLD
        setTextColor(if (primary) Color.WHITE else Color.parseColor("#141414"))
        background = if (primary) pillBg("#141414") else pillBg("#F3F3F3", strokeHex = "#E0E0E0")
        setPadding(dp(16), dp(12), dp(16), dp(12))
        stateListAnimator = null
        setOnClickListener { onClick() }
    }

    private fun wrapParams(bottomMargin: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            this.bottomMargin = bottomMargin
            gravity = Gravity.START
        }

    private fun matchWrapParams(bottomMargin: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            this.bottomMargin = bottomMargin
        }
}
