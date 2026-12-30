package com.vaibhavrank.fitpulse.heightsensor

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.sqrt

private const val EVENT = "reading"
private const val PRESSURE_INTERVAL_US = 250_000
private const val MOTION_INTERVAL_US = 40_000
/** How often readings are sent on a phone without a pressure sensor. */
private const val READING_NS = 250_000_000L
/** Shaking is measured over this time. */
private const val MOTION_WINDOW_NS = 1_000_000_000L
/** Longest workout. Afterwards the phone may sleep even if nobody stopped the readings. */
private const val MAX_WAKE_MS = 24 * 60 * 60 * 1000L

/**
 * Air pressure and how the phone moves, about four times a second. Phones without a
 * pressure sensor send only the movement.
 *
 * Unlike expo-sensors, this goes on while the screen is off. The app must have its
 * foreground service running then, or Android stops the readings.
 */
class HeightSensorModule : Module(), SensorEventListener {
  private var thread: HandlerThread? = null
  private var wakeLock: PowerManager.WakeLock? = null
  /** Times and accelerations in the last second. Only the sensor thread uses them. */
  private val motion = ArrayDeque<Pair<Long, Double>>()
  /** Times in milliseconds and accelerations since the last reading, by turns. */
  private val samples = mutableListOf<Double>()
  private var hasPressure = false
  private var lastReading = 0L

  private val sensors: SensorManager?
    get() = appContext.reactContext?.getSystemService(Context.SENSOR_SERVICE) as? SensorManager

  override fun definition() = ModuleDefinition {
    Name("HeightSensor")
    Events(EVENT)

    Function("isAvailable") { sensors?.getDefaultSensor(Sensor.TYPE_PRESSURE) != null }

    OnStartObserving { start() }
    OnStopObserving { stop() }
    OnDestroy { stop() }
  }

  @Synchronized
  private fun start() {
    val manager = sensors ?: return
    if (thread != null) return
    val pressure = manager.getDefaultSensor(Sensor.TYPE_PRESSURE)
    val acceleration = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    if (pressure == null && acceleration == null) return
    val started = HandlerThread("height-sensor").apply { start() }
    val handler = Handler(started.looper)
    handler.post {
      motion.clear()
      samples.clear()
      hasPressure = pressure != null
    }
    thread = started
    pressure?.let { manager.registerListener(this, it, PRESSURE_INTERVAL_US, handler) }
    acceleration?.let { manager.registerListener(this, it, MOTION_INTERVAL_US, handler) }
    val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager
    wakeLock = power?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FitPulse:height")?.apply {
      acquire(MAX_WAKE_MS)
    }
  }

  @Synchronized
  private fun stop() {
    sensors?.unregisterListener(this)
    thread?.quitSafely()
    thread = null
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
      val (x, y, z) = event.values
      val acceleration = sqrt((x * x + y * y + z * z).toDouble())
      motion.addLast(event.timestamp to acceleration)
      while (event.timestamp - motion.first().first > MOTION_WINDOW_NS) motion.removeFirst()
      samples.add(event.timestamp / 1e6)
      samples.add(acceleration)
      if (!hasPressure && event.timestamp - lastReading >= READING_NS) {
        lastReading = event.timestamp
        send(null)
      }
      return
    }
    send(event.values[0].toDouble())
  }

  private fun send(pressure: Double?) {
    sendEvent(
      EVENT,
      mapOf(
        "pressure" to pressure,
        "motion" to shaking(),
        "samples" to samples.toList(),
        "time" to System.currentTimeMillis().toDouble(),
      ),
    )
    samples.clear()
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  /** Standard deviation of the acceleration in m/s², or null without that sensor. */
  private fun shaking(): Double? {
    if (motion.size < 5) return null
    val mean = motion.sumOf { it.second } / motion.size
    return sqrt(motion.sumOf { (it.second - mean) * (it.second - mean) } / motion.size)
  }
}
