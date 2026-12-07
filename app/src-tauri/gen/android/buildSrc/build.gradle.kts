plugins {
    `kotlin-dsl`
}

gradlePlugin {
    plugins {
        create("pluginsForCoolKids") {
            id = "rust"
            implementationClass = "RustPlugin"
        }
    }
}

repositories {
    google()
    mavenCentral()
}

dependencies {
    compileOnly(gradleApi())
    implementation("com.android.tools.build:gradle:9.5.2")
    // LiteRT-LM 0.17+ wymaga Kotlina 2.3+ (szablon Tauri ma 2.2)
    implementation("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.0")
}

