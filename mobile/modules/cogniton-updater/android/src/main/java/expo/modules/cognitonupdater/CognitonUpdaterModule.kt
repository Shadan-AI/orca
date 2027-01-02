package expo.modules.cognitonupdater

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

class UpdateFileProvider : FileProvider()

private const val ORIGIN = "https://cogniton.shadanai.com"
private const val APP_ID = "com.shadanai.cogniton.world"
private const val MAX_BYTES = 536870912
private const val APK_TYPE = "application/vnd.android.package-archive"

class CognitonUpdaterModule : Module() {
  private val running = AtomicBoolean()
  @Volatile private var cancelled = false
  @Volatile private var received = 0
  @Volatile private var ready: File? = null

  override fun definition() = ModuleDefinition {
    Name("CognitonUpdater")

    Function("progress") { received }
    Function("cancel") { cancelled = true }
    OnDestroy { cancelled = true }

    AsyncFunction("prepare") { version: String, code: Int, size: Int, digest: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null || context.packageName != APP_ID || !running.compareAndSet(false, true)) {
        promise.resolve("busy")
        return@AsyncFunction
      }
      ready = null
      received = 0
      cancelled = false
      thread(name = "CognitonUpdate") {
        val result = try {
          prepare(context, version, code, size, digest)
        } catch (_: IOException) {
          "network"
        } catch (_: Exception) {
          "invalid"
        } finally {
          running.set(false)
        }
        promise.resolve(if (cancelled) "cancelled" else result)
      }
    }

    AsyncFunction("permission") {
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      try {
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:" + activity.packageName)))
        true
      } catch (_: Exception) {
        false
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("install") {
      val activity = appContext.currentActivity ?: return@AsyncFunction "retry"
      val apk = ready ?: return@AsyncFunction "retry"
      if (cancelled || !apk.isFile || running.get()) return@AsyncFunction "retry"
      if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
        return@AsyncFunction "permission"
      }
      try {
        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".updates", apk)
        activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, APK_TYPE)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        })
        "launched"
      } catch (_: Exception) {
        "installer"
      }
    }.runOnQueue(Queues.MAIN)
  }

  private fun prepare(context: Context, version: String, code: Int, size: Int, digest: String): String {
    if (!version.matches(Regex("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")) ||
        !digest.matches(Regex("[a-f0-9]{64}")) || size !in 1..MAX_BYTES) return "invalid"
    val dir = File(context.cacheDir, "cogniton-updates")
    if (!dir.isDirectory && !dir.mkdirs()) return "storage"
    val file = File(dir, "$digest.apk")
    dir.listFiles()?.filter { it != file }?.forEach { it.delete() }
    val part = File(dir, "$digest.part")
    try {
      if (!file.isFile) {
        if (dir.usableSpace < size.toLong() + 8388608) return "storage"
        val result = download(version, size, part)
        if (result != null) return result
        if (!part.renameTo(file)) return "storage"
      }
      received = size
      if (!verify(context, file, version, code, size, digest)) {
        file.delete()
        return "invalid"
      }
      if (cancelled) return "cancelled"
      ready = file
      return "ready"
    } finally {
      part.delete()
    }
  }

  private fun download(version: String, size: Int, file: File): String? {
    val url = URL("$ORIGIN/help/downloads/Cogniton-World-$version.apk")
    // On transient disconnects keep this attempt's prefix. Never carry partials
    // across updates or cancellation. The complete APK is verified before use.
    for (attempt in 0..2) {
      if (cancelled) return "cancelled"
      if (attempt > 0) Thread.sleep(500L * attempt)
      if (cancelled) return "cancelled"
      val result = try {
        fetchPart(url, size, file)
      } catch (_: IOException) {
        "network"
      }
      if (result != "network") return result
    }
    return "network"
  }

  private fun fetchPart(url: URL, size: Int, file: File): String? {
    val offset = file.length()
    if (offset == size.toLong()) return null
    if (offset > size) return "invalid"
    val connection = url.openConnection() as HttpURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.connectTimeout = 15000
      connection.readTimeout = 30000
      connection.setRequestProperty("Accept-Encoding", "identity")
      if (offset > 0) connection.setRequestProperty("Range", "bytes=$offset-")
      val append = when (connection.responseCode) {
        200 -> false // Full response, even when a proxy ignores Range.
        206 -> {
          val expected = "bytes $offset-${size - 1}/$size"
          if (offset == 0L || connection.getHeaderField("Content-Range") != expected) return "invalid"
          true
        }
        else -> return "network"
      }
      received = if (append) offset.toInt() else 0
      if (connection.contentLength != -1 && connection.contentLength != size - received) return "invalid"
      connection.inputStream.use { input ->
        FileOutputStream(file, append).buffered().use { output ->
          val bytes = ByteArray(65536)
          while (!cancelled) {
            val count = input.read(bytes)
            if (count == -1) break
            if (received + count > size) return "invalid"
            output.write(bytes, 0, count)
            received += count
          }
        }
      }
      return if (received == size) null else "network"
    } finally {
      connection.disconnect()
    }
  }

  @Suppress("DEPRECATION")
  private fun verify(context: Context, file: File, version: String, code: Int, size: Int, digest: String): Boolean {
    if (file.length() != size.toLong()) return false
    val hash = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val bytes = ByteArray(65536)
      while (true) {
        val count = input.read(bytes)
        if (count == -1) break
        hash.update(bytes, 0, count)
      }
    }
    if (hash.digest().joinToString("") { "%02x".format(it) } != digest) return false
    val pm = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val current = pm.getPackageInfo(context.packageName, flags)
    val next = pm.getPackageArchiveInfo(file.absolutePath, flags) ?: return false
    val signer = certificate(current) ?: return false
    fun build(info: PackageInfo): Long =
      if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    return next.packageName == current.packageName && next.versionName == version &&
      build(next) == code.toLong() && build(next) > build(current) && certificate(next) == signer
  }

  @Suppress("DEPRECATION")
  private fun certificate(info: PackageInfo) =
    if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners?.singleOrNull()
    else info.signatures?.singleOrNull()
}
