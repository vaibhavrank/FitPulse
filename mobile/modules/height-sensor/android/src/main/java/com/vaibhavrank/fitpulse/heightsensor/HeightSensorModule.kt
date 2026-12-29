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
/** Shaking is measured over this time. */
private const val MOTION_WINDOW_NS = 1_000_000_000L
/** Longest workout. Afterwards the phone may sleep even if nobody stopped the readings. */
private const val MAX_WAKE_MS = 24 * 60 * 60 * 1000L

/**
 * Air pressure and how much the phone shakes, about four times a second.
 *
 * Unlike expo-sensors, this goes on while the screen is off. The app must have its
 * foreground service running then, or Android stops the readings.
 */
class HeightSensorModule : Module(), SensorEventListener {
  private var thread: HandlerThread? = null
  private var wakeLock: PowerManager.WakeLock? = null
  /** Times and accelerations in the last second. Only the sensor thread uses them. */
  private val motion = ArrayDeque<Pair<Long, Double>>()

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
    val pressure = manager.getDefaultSensor(Sensor.TYPE_PRESSURE) ?: return
    if (thread != null) return
    val started = HandlerThread("height-sensor").apply { start() }
    val handler = Handler(started.looper)
    handler.post { motion.clear() }
    thread = started
    manager.registerListener(this, pressure, PRESSURE_INTERVAL_US, handler)
    manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let {
      manager.registerListener(this, it, MOTION_INTERVAL_US, handler)
    }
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
      motion.addLast(event.timestamp to sqrt((x * x + y * y + z * z).toDouble()))
      while (event.timestamp - motion.first().first > MOTION_WINDOW_NS) motion.removeFirst()
      return
    }
    sendEvent(
      EVENT,
      mapOf(
        "pressure" to event.values[0].toDouble(),
        "motion" to shaking(),
        "time" to System.currentTimeMillis().toDouble(),
      ),
    )
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  /** Standard deviation of the acceleration in m/s², or null without that sensor. */
  private fun shaking(): Double? {
    if (motion.size < 5) return null
    val mean = motion.sumOf { it.second } / motion.size
    return sqrt(motion.sumOf { (it.second - mean) * (it.second - mean) } / motion.size)
  }
}
