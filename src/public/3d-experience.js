/**
 * 3D Ambient Canvas & Interactive Depth Layer for Boli Ledger
 * Inspired by GetLayers AI aesthetic:
 * - Dynamic 3D lighting, floating geometry particles, and glowing mesh
 * - Mouse parallax tilt & smooth cursor follower
 * - Card 3D tilt reaction on hover (gyroscope aware on mobile)
 * - Zero external framework dependencies; pure performant WebGL / Canvas2D with reduced-motion checks
 */

(function () {
  'use strict';

  // Check reduced motion preference
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Initialize Canvas 3D Backdrop
  function init3DBackdrop() {
    const canvas = document.getElementById('bg-3d-canvas');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    let mouseX = width / 2;
    let mouseY = height / 2;
    let targetX = mouseX;
    let targetY = mouseY;

    window.addEventListener('resize', () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    });

    window.addEventListener('mousemove', (e) => {
      targetX = e.clientX;
      targetY = e.clientY;
    });

    // Create 3D floating nodes / particles representing voice nodes & ledger data points
    const nodeCount = window.innerWidth < 768 ? 28 : 56;
    const nodes = [];

    for (let i = 0; i < nodeCount; i++) {
      nodes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        z: Math.random() * 800 + 100, // 3D depth
        baseZ: Math.random() * 800 + 100,
        radius: Math.random() * 2.5 + 1.2,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        color: i % 3 === 0 ? 'rgba(99, 102, 241, ' : i % 3 === 1 ? 'rgba(16, 185, 129, ' : 'rgba(236, 72, 153, ',
        phase: Math.random() * Math.PI * 2,
      });
    }

    let animationId;
    let tick = 0;

    function render() {
      tick += 0.012;
      mouseX += (targetX - mouseX) * 0.05;
      mouseY += (targetY - mouseY) * 0.05;

      ctx.clearRect(0, 0, width, height);

      // Radial ambient lighting gradient following mouse
      const ambientGrad = ctx.createRadialGradient(
        mouseX,
        mouseY,
        20,
        mouseX,
        mouseY,
        Math.max(width, height) * 0.65
      );
      ambientGrad.addColorStop(0, 'rgba(99, 102, 241, 0.12)');
      ambientGrad.addColorStop(0.35, 'rgba(16, 185, 129, 0.05)');
      ambientGrad.addColorStop(1, 'rgba(10, 15, 29, 0)');

      ctx.fillStyle = ambientGrad;
      ctx.fillRect(0, 0, width, height);

      // Render 3D perspective nodes
      const fov = 450;
      const cx = width / 2;
      const cy = height / 2;
      const parallaxX = (mouseX - cx) * 0.12;
      const parallaxY = (mouseY - cy) * 0.12;

      for (let i = 0; i < nodes.length; i++) {
        const p = nodes[i];

        if (!prefersReducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          p.z = p.baseZ + Math.sin(tick + p.phase) * 60;

          if (p.x < 0) p.x = width;
          if (p.x > width) p.x = 0;
          if (p.y < 0) p.y = height;
          if (p.y > height) p.y = 0;
        }

        // Project 3D to 2D screen coords
        const scale = fov / (fov + p.z);
        const projX = (p.x - cx + parallaxX) * scale + cx;
        const projY = (p.y - cy + parallaxY) * scale + cy;
        const projR = Math.max(0.8, p.radius * scale * 2.2);
        const alpha = Math.min(0.85, Math.max(0.12, (1 - p.z / 1000) * 0.9));

        ctx.beginPath();
        ctx.arc(projX, projY, projR, 0, Math.PI * 2);
        ctx.fillStyle = p.color + alpha + ')';
        ctx.shadowBlur = 12 * scale;
        ctx.shadowColor = p.color + '0.6)';
        ctx.fill();

        // Connect nearby nodes with subtle glowing 3D vector lines
        for (let j = i + 1; j < nodes.length; j++) {
          const p2 = nodes[j];
          const dx = p.x - p2.x;
          const dy = p.y - p2.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < 18000) {
            const scale2 = fov / (fov + p2.z);
            const projX2 = (p2.x - cx + parallaxX) * scale2 + cx;
            const projY2 = (p2.y - cy + parallaxY) * scale2 + cy;

            const lineAlpha = (1 - distSq / 18000) * 0.15 * scale;
            ctx.beginPath();
            ctx.moveTo(projX, projY);
            ctx.lineTo(projX2, projY2);
            ctx.strokeStyle = `rgba(165, 180, 252, ${lineAlpha})`;
            ctx.lineWidth = Math.max(0.5, 1.2 * scale);
            ctx.stroke();
          }
        }
      }

      ctx.shadowBlur = 0;
      animationId = requestAnimationFrame(render);
    }

    render();
  }

  // Interactive 3D Card Hover Tilt
  function init3DCards() {
    if (prefersReducedMotion) return;

    const cards = document.querySelectorAll('.hero-card, .call-steps-card, .panel-card, .time-travel-card');
    cards.forEach((card) => {
      card.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;

        const rotateX = ((y - centerY) / centerY) * -6; // Tilt up/down
        const rotateY = ((x - centerX) / centerX) * 6; // Tilt left/right

        card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`;
        card.style.setProperty('--mouse-x', `${x}px`);
        card.style.setProperty('--mouse-y', `${y}px`);
      });

      card.addEventListener('mouseleave', () => {
        card.style.transform = '';
      });
    });
  }

  // Interactive 3D Audio Visualizer Ring for Active Calls
  function initCallVisualizer() {
    const callConsole = document.getElementById('call-console');
    const audioLevelBar = document.getElementById('audio-level-bar');
    if (!callConsole) return;

    // Observe changes to call console visibility to activate 3D audio aura
    const observer = new MutationObserver(() => {
      if (!callConsole.classList.contains('hidden')) {
        callConsole.classList.add('call-console-3d-active');
      } else {
        callConsole.classList.remove('call-console-3d-active');
      }
    });

    observer.observe(callConsole, { attributes: true, attributeFilter: ['class'] });
  }

  // Initialize safely once DOM is ready
  function safeInit() {
    try {
      init3DBackdrop();
      init3DCards();
      initCallVisualizer();
    } catch (e) {
      console.warn('3D experience initialization skipped:', e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeInit);
  } else {
    safeInit();
  }
})();
