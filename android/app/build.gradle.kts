import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val spec = rootDir.resolve("../spec")
val shared = layout.buildDirectory.dir("shared")

// Words, icons, fonts and the sample page are written once for all three apps, in spec/ and web/art
abstract class SharedFiles : DefaultTask() {
    @get:InputDirectory abstract val spec: DirectoryProperty
    @get:InputDirectory abstract val art: DirectoryProperty
    @get:InputDirectory abstract val models: DirectoryProperty
    @get:OutputDirectory abstract val assets: DirectoryProperty
    @get:OutputDirectory abstract val res: DirectoryProperty

    @TaskAction fun copy() {
        val a = assets.get().asFile.apply { deleteRecursively(); mkdirs() }
        for (n in listOf("strings", "icons", "site")) spec.get().file("$n.json").asFile.copyTo(a.resolve("$n.json"))
        spec.get().file("sample/sample.json").asFile.copyTo(a.resolve("sample.json"))
        art.get().file("sample.jpg").asFile.copyTo(a.resolve("sample.jpg"))
        // The list of tools, and the small files that come inside the app: tools/models.py says which
        val list = models.get().file("models.json").asFile
        list.copyTo(a.resolve("models.json"))
        @Suppress("UNCHECKED_CAST")
        val tools = (groovy.json.JsonSlurper().parse(list) as Map<String, Any>)["tools"] as List<Map<String, Any>>
        for (tool in tools) for (f in tool["files"] as List<Map<String, Any>>) if (f["bundled"] == true)
            a.resolve("bundle/${tool["id"]}/${f["name"]}").also { it.parentFile.mkdirs() }.writeBytes((f["parts"] as List<String>).fold(ByteArray(0)) { all, p -> all + models.get().file(p).asFile.readBytes() })
        val fonts = res.get().asFile.apply { deleteRecursively() }.resolve("font").apply { mkdirs() }
        spec.get().dir("fonts").asFile.listFiles { f -> f.extension == "ttf" }!!.forEach { it.copyTo(fonts.resolve(it.name)) }
    }
}
val sharedFiles = tasks.register<SharedFiles>("sharedFiles") {
    spec.set(rootDir.resolve("../spec"))
    art.set(rootDir.resolve("../web/art"))
    models.set(rootDir.resolve("../web/models"))
}
androidComponents.onVariants { v ->
    v.sources.assets?.addGeneratedSourceDirectory(sharedFiles, SharedFiles::assets)
    v.sources.res?.addGeneratedSourceDirectory(sharedFiles, SharedFiles::res)
}

// The release key stays outside the repository: android/keystore.properties, or environment variables in CI
val key = Properties().apply { rootDir.resolve("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }
fun secret(name: String): String? = key.getProperty(name) ?: System.getenv("AANGAN_" + name.uppercase())

android {
    namespace = "np.aangan"
    compileSdk = 36
    ndkVersion = "27.2.12479018"
    defaultConfig {
        applicationId = "np.aangan"
        minSdk = 21
        targetSdk = 36
        versionCode = 5
        versionName = rootDir.resolve("../VERSION").readText().trim()
        externalNativeBuild { cmake { arguments += listOf("-DANDROID_STL=c++_static", "-DCMAKE_BUILD_TYPE=Release", "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON") } }
        ndk { abiFilters += (System.getenv("AANGAN_ABIS") ?: "arm64-v8a,armeabi-v7a,x86_64").split(",") }
    }
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" } }
    signingConfigs {
        if (secret("store") != null) create("release") {
            storeFile = file(secret("store")!!)
            storePassword = secret("password"); keyAlias = secret("alias") ?: "aangan"; keyPassword = secret("password")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
    buildFeatures { compose = true }
    packaging { resources.excludes += listOf("META-INF/*.version", "META-INF/**/LICENSE*", "kotlin/**", "DebugProbesKt.bin") }
    testOptions { unitTests { isIncludeAndroidResources = true; all { it.maxHeapSize = "3g"; it.systemProperty("robolectric.graphicsMode", "NATIVE"); it.systemProperty("shots", System.getenv("AANGAN_SHOTS") ?: ""); it.systemProperty("root", rootDir.parentFile.path); it.systemProperty("java.library.path", rootDir.resolve("../build/jni").path); val jars = System.getenv("ROBOLECTRIC_JARS") ?: layout.buildDirectory.dir("robolectric-jars").get().asFile.path; it.systemProperty("robolectric.offline", "true"); it.systemProperty("robolectric.dependency.dir", jars) } } }
    lint { abortOnError = true; disable += listOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion") }
}

val robolectricSdk34 by configurations.creating { isTransitive = false }
val robolectricSdk21 by configurations.creating { isTransitive = false }
val prepareRobolectricJars by tasks.registering(Copy::class) {
    from(robolectricSdk34, robolectricSdk21)
    into(layout.buildDirectory.dir("robolectric-jars"))
}
val hostJniDir = rootDir.resolve("../build/jni")
val configureHostJni by tasks.registering(Exec::class) {
    commandLine("cmake", "-S", file("src/main/cpp").path, "-B", hostJniDir.path, "-DCMAKE_BUILD_TYPE=Release")
}
val buildHostJni by tasks.registering(Exec::class) {
    dependsOn(configureHostJni)
    commandLine("cmake", "--build", hostJniDir.path, "--parallel")
}
tasks.withType<Test>().configureEach {
    dependsOn(prepareRobolectricJars, buildHostJni)
}

dependencies {
    val compose = platform("androidx.compose:compose-bom:2025.06.01")
    implementation(compose)
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.activity:activity-compose:1.10.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.15.1")
    robolectricSdk34("org.robolectric:android-all-instrumented:14-robolectric-10818077-i7")
    robolectricSdk21("org.robolectric:android-all-instrumented:5.0.2_r3-robolectric-r0-i7")
    testImplementation(compose)
    testImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
