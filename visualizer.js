/**
 * Neural Network Audio Visualizer
 * An audio-reactive particle system with neural network aesthetics
 * Uses Web Audio API for frequency analysis
 */

// ========================================
// Configuration
// ========================================
const CONFIG = {
    // Particle settings
    particleCount: 150,
    particleMinRadius: 2,
    particleMaxRadius: 5,
    particleSpeed: 0.3,

    // Connection settings
    connectionDistance: 150,
    maxConnections: 6,
    connectionOpacityBase: 0.15,
    connectionOpacityMax: 0.8,

    // Audio settings
    fftSize: 256,
    smoothingTimeConstant: 0.8,
    bassThreshold: 0.5,

    // Animation settings
    bassMultiplier: 3.5,
    volumeMultiplier: 2.5,
    returnSpeed: 0.02,

    // Colors (Cyan and Magenta neon)
    colors: {
        cyan: { r: 0, g: 245, b: 255 },
        magenta: { r: 255, g: 0, b: 255 },
        white: { r: 255, g: 255, b: 255 }
    }
};

// ========================================
// Global State
// ========================================
let canvas, ctx;
let particles = [];
let audioContext, analyser, microphone;
let frequencyData, timeDomainData;
let isAudioActive = false;
let animationId;
let lastFrameTime = 0;
let fps = 60;
let frameCount = 0;
let connectionCount = 0;

// ========================================
// Particle Class
// ========================================
class Particle {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.baseX = x;
        this.baseY = y;
        this.vx = (Math.random() - 0.5) * CONFIG.particleSpeed;
        this.vy = (Math.random() - 0.5) * CONFIG.particleSpeed;
        this.radius = CONFIG.particleMinRadius + Math.random() * (CONFIG.particleMaxRadius - CONFIG.particleMinRadius);
        this.baseRadius = this.radius;

        // Randomly assign cyan or magenta
        this.isCyan = Math.random() > 0.5;
        this.color = this.isCyan ? CONFIG.colors.cyan : CONFIG.colors.magenta;

        // Glow intensity
        this.glowIntensity = 0.5 + Math.random() * 0.5;
        this.pulseOffset = Math.random() * Math.PI * 2;

        // Audio reactivity strength
        this.audioReactivity = 0.5 + Math.random() * 0.5;
    }

    update(audioLevel, bassLevel, deltaTime) {
        // Base floating movement
        const time = Date.now() * 0.001;
        const floatX = Math.sin(time + this.pulseOffset) * 0.5;
        const floatY = Math.cos(time * 0.8 + this.pulseOffset) * 0.5;

        // Calculate audio-reactive velocity boost
        const velocityBoost = 1 + (audioLevel * CONFIG.volumeMultiplier);
        const bassBoost = this.isCyan ? 1 : (1 + bassLevel * CONFIG.bassMultiplier);

        // Update position
        this.x += (this.vx * velocityBoost * bassBoost + floatX) * deltaTime * 60;
        this.y += (this.vy * velocityBoost * bassBoost + floatY) * deltaTime * 60;

        // Boundary wrapping with margin
        const margin = 50;
        if (this.x < -margin) this.x = canvas.width + margin;
        if (this.x > canvas.width + margin) this.x = -margin;
        if (this.y < -margin) this.y = canvas.height + margin;
        if (this.y > canvas.height + margin) this.y = -margin;

        // Slowly change direction
        if (Math.random() < 0.01) {
            this.vx += (Math.random() - 0.5) * 0.1;
            this.vy += (Math.random() - 0.5) * 0.1;

            // Limit velocity
            const maxVel = CONFIG.particleSpeed * 2;
            this.vx = Math.max(-maxVel, Math.min(maxVel, this.vx));
            this.vy = Math.max(-maxVel, Math.min(maxVel, this.vy));
        }

        // Audio-reactive radius pulsing
        const targetRadius = this.baseRadius * (1 + audioLevel * this.audioReactivity);
        this.radius += (targetRadius - this.radius) * 0.1;

        // Update glow intensity based on audio
        this.glowIntensity = 0.5 + audioLevel * 0.5;
    }

    draw() {
        const { r, g, b } = this.color;
        const glowSize = this.radius * (2 + this.glowIntensity * 2);

        // Outer glow
        const gradient = ctx.createRadialGradient(
            this.x, this.y, 0,
            this.x, this.y, glowSize
        );
        gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${this.glowIntensity * 0.8})`);
        gradient.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${this.glowIntensity * 0.3})`);
        gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.beginPath();
        ctx.arc(this.x, this.y, glowSize, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();

        // Core particle
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.8 + this.glowIntensity * 0.2})`;
        ctx.fill();

        // Inner bright core
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.3 + this.glowIntensity * 0.5})`;
        ctx.fill();
    }
}

// ========================================
// Initialization
// ========================================
function initCanvas() {
    canvas = document.getElementById('neural-canvas');
    ctx = canvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
}

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    // Reinitialize particles on resize
    if (particles.length > 0) {
        initParticles();
    }
}

function initParticles() {
    particles = [];
    for (let i = 0; i < CONFIG.particleCount; i++) {
        const x = Math.random() * canvas.width;
        const y = Math.random() * canvas.height;
        particles.push(new Particle(x, y));
    }
    updateStats();
}

// ========================================
// Audio Setup
// ========================================
async function initAudio() {
    try {
        // Create audio context
        audioContext = new (window.AudioContext || window.webkitAudioContext)();

        // Request microphone access
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
            }
        });

        // Create analyser
        analyser = audioContext.createAnalyser();
        analyser.fftSize = CONFIG.fftSize;
        analyser.smoothingTimeConstant = CONFIG.smoothingTimeConstant;

        // Connect microphone to analyser
        microphone = audioContext.createMediaStreamSource(stream);
        microphone.connect(analyser);

        // Initialize data arrays
        frequencyData = new Uint8Array(analyser.frequencyBinCount);
        timeDomainData = new Uint8Array(analyser.frequencyBinCount);

        isAudioActive = true;
        return true;
    } catch (error) {
        console.error('Audio initialization failed:', error);
        alert('Microphone access denied or not available. The visualizer will run without audio reactivity.');
        return false;
    }
}

function getAudioData() {
    if (!isAudioActive || !analyser) {
        return { volume: 0, bass: 0, treble: 0 };
    }

    analyser.getByteFrequencyData(frequencyData);
    analyser.getByteTimeDomainData(timeDomainData);

    // Calculate overall volume (RMS)
    let sumOfSquares = 0;
    for (let i = 0; i < timeDomainData.length; i++) {
        const normalized = (timeDomainData[i] - 128) / 128;
        sumOfSquares += normalized * normalized;
    }
    const volume = Math.sqrt(sumOfSquares / timeDomainData.length);

    // Calculate bass (low frequencies - first 1/8 of spectrum)
    const bassEnd = Math.floor(frequencyData.length / 8);
    let bassSum = 0;
    for (let i = 0; i < bassEnd; i++) {
        bassSum += frequencyData[i];
    }
    const bass = (bassSum / bassEnd) / 255;

    // Calculate treble (high frequencies - last 1/4 of spectrum)
    const trebleStart = Math.floor(frequencyData.length * 0.75);
    let trebleSum = 0;
    for (let i = trebleStart; i < frequencyData.length; i++) {
        trebleSum += frequencyData[i];
    }
    const treble = (trebleSum / (frequencyData.length - trebleStart)) / 255;

    return { volume: Math.min(volume * 3, 1), bass, treble };
}

// ========================================
// Drawing Functions
// ========================================
function drawConnections(audioLevel, bassLevel) {
    connectionCount = 0;

    for (let i = 0; i < particles.length; i++) {
        let connectionsMade = 0;

        for (let j = i + 1; j < particles.length && connectionsMade < CONFIG.maxConnections; j++) {
            const dx = particles[i].x - particles[j].x;
            const dy = particles[i].y - particles[j].y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            // Dynamic connection distance based on audio
            const maxDistance = CONFIG.connectionDistance * (1 + audioLevel * 0.5);

            if (distance < maxDistance) {
                connectionsMade++;
                connectionCount++;

                // Calculate opacity based on distance and audio
                const distanceRatio = 1 - (distance / maxDistance);
                const baseOpacity = CONFIG.connectionOpacityBase + (audioLevel * (CONFIG.connectionOpacityMax - CONFIG.connectionOpacityBase));
                const opacity = distanceRatio * baseOpacity;

                // Determine connection color (blend between particle colors)
                const p1 = particles[i];
                const p2 = particles[j];

                let color;
                if (p1.isCyan === p2.isCyan) {
                    color = p1.color;
                } else {
                    // Blend colors for connections between different colored particles
                    color = {
                        r: (p1.color.r + p2.color.r) / 2,
                        g: (p1.color.g + p2.color.g) / 2,
                        b: (p1.color.b + p2.color.b) / 2
                    };
                }

                // Draw connection with glow effect
                const lineWidth = 0.5 + audioLevel * 2 + bassLevel;

                // Glow layer
                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.strokeStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${opacity * 0.3})`;
                ctx.lineWidth = lineWidth * 3;
                ctx.stroke();

                // Core line
                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.strokeStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${opacity})`;
                ctx.lineWidth = lineWidth;
                ctx.stroke();
            }
        }
    }
}

// ========================================
// UI Updates
// ========================================
function updateUI(audioData) {
    const volumeFill = document.getElementById('volume-fill');
    const bassIndicator = document.getElementById('bass-indicator');

    if (volumeFill) {
        volumeFill.style.width = `${audioData.volume * 100}%`;
    }

    if (bassIndicator) {
        if (audioData.bass > CONFIG.bassThreshold) {
            bassIndicator.classList.add('active');
        } else {
            bassIndicator.classList.remove('active');
        }
    }
}

function updateStats() {
    const nodeCountEl = document.getElementById('node-count');
    const connectionCountEl = document.getElementById('connection-count');
    const fpsCounterEl = document.getElementById('fps-counter');

    if (nodeCountEl) nodeCountEl.textContent = particles.length;
    if (connectionCountEl) connectionCountEl.textContent = connectionCount;
    if (fpsCounterEl) fpsCounterEl.textContent = fps;
}

function calculateFPS(timestamp) {
    frameCount++;

    if (timestamp - lastFrameTime >= 1000) {
        fps = frameCount;
        frameCount = 0;
        lastFrameTime = timestamp;
        updateStats();
    }
}

// ========================================
// Animation Loop
// ========================================
function animate(timestamp) {
    animationId = requestAnimationFrame(animate);

    // Calculate delta time for smooth animation
    const deltaTime = Math.min((timestamp - (lastFrameTime || timestamp)) / 1000, 0.1);

    // Calculate FPS
    calculateFPS(timestamp);

    // Get audio data
    const audioData = getAudioData();

    // Clear canvas with slight fade for trail effect
    ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Update and draw connections first (behind particles)
    drawConnections(audioData.volume, audioData.bass);

    // Update and draw particles
    for (const particle of particles) {
        particle.update(audioData.volume, audioData.bass, deltaTime || 0.016);
        particle.draw();
    }

    // Update UI elements
    updateUI(audioData);
}

// ========================================
// Event Handlers
// ========================================
function handleStart() {
    initAudio().then(success => {
        // Hide permission overlay
        const overlay = document.getElementById('permission-overlay');
        if (overlay) {
            overlay.classList.add('hidden');
        }

        // Show controls and info panel
        const controls = document.getElementById('controls');
        const infoPanel = document.getElementById('info-panel');
        if (controls) controls.classList.remove('hidden');
        if (infoPanel) infoPanel.classList.remove('hidden');

        // Initialize particles and start animation
        initParticles();
        animate(performance.now());
    });
}

// ========================================
// Entry Point
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    initCanvas();

    // Set up start button
    const startBtn = document.getElementById('start-btn');
    if (startBtn) {
        startBtn.addEventListener('click', handleStart);
    }

    // Handle keyboard shortcut to toggle info
    document.addEventListener('keydown', (e) => {
        if (e.key === 'i' || e.key === 'I') {
            const infoContent = document.querySelector('.info-content');
            if (infoContent) {
                infoContent.style.opacity = infoContent.style.opacity === '1' ? '0' : '1';
                infoContent.style.pointerEvents = infoContent.style.pointerEvents === 'all' ? 'none' : 'all';
            }
        }
    });
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (animationId) {
        cancelAnimationFrame(animationId);
    }
    if (audioContext) {
        audioContext.close();
    }
});
