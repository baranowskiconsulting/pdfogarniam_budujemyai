import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Klucz podpisu wydania (poza repo). Bez pliku buduje się tylko wersja niepodpisana/debug.
// Ścieżka: zmienna PDFOGARNIAM_KLUCZ albo domyślnie C:/dev/_tmp/pdfogarniam/klucze/keystore.properties
val kluczWydania = Properties().apply {
    val plik = file(System.getenv("PDFOGARNIAM_KLUCZ") ?: "C:/dev/_tmp/pdfogarniam/klucze/keystore.properties")
    if (plik.exists()) {
        plik.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 37
    namespace = "pl.pdfogarniam.app"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "pl.pdfogarniam.app"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (!kluczWydania.isEmpty) {
            create("wydanie") {
                storeFile = file(kluczWydania.getProperty("storeFile"))
                storePassword = kluczWydania.getProperty("password")
                keyAlias = kluczWydania.getProperty("keyAlias")
                keyPassword = kluczWydania.getProperty("password")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (!kluczWydania.isEmpty) {
                signingConfig = signingConfigs.getByName("wydanie")
            }
            // Bez zmniejszania kodu (R8): usuwało klasy androidx.work/Room z zależności
            // i wydanie wysypywało się przy starcie („Failed to create … WorkDatabase”).
            optimization {
               enable = false
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    // lokalny model językowy (Google AI Edge, Apache-2.0)
    implementation("com.google.ai.edge.litertlm:litertlm-android:0.20.1")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
