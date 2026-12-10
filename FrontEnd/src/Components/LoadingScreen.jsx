import { useEffect, useState } from "react";
import "./LoadingScreen.css";

const loadingMessages = [
  "Initializing Nexus...",
  "Preparing your workspace...",
  "Loading your dashboard...",
  "Almost ready...",
];

export default function LoadingScreen({ message }) {
  const [messageIndex, setMessageIndex] = useState(0);
  const [shootingStars, setShootingStars] = useState([]);
  const hasCustomMessage = Boolean(message);

  useEffect(() => {
    if (hasCustomMessage || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      setMessageIndex((index) => (index + 1) % loadingMessages.length);
    }, 2200);
    return () => window.clearInterval(intervalId);
  }, [hasCustomMessage]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }

    let isMounted = true;
    let nextSpawnTimeout;
    let nextId = 0;
    const removalTimeouts = new Set();

    const scheduleShootingStar = () => {
      nextSpawnTimeout = window.setTimeout(() => {
        if (!isMounted) return;

        const id = nextId++;
        const duration = 1100 + Math.random() * 1100;
        const travelX = 25 + Math.random() * 45;
        const travelY = (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 38);
        const angle = Math.atan2(
          (travelY / 100) * window.innerHeight,
          (travelX / 100) * window.innerWidth,
        ) * (180 / Math.PI);
        const removalTimeout = window.setTimeout(() => {
          setShootingStars((current) => current.filter((star) => star.id !== id));
          removalTimeouts.delete(removalTimeout);
        }, duration);
        removalTimeouts.add(removalTimeout);
        setShootingStars((current) => [
          ...current.filter((star) => star.id !== id).slice(-1),
          {
            id,
            duration,
            top: 5 + Math.random() * 78,
            left: -12 + Math.random() * 80,
            angle,
            travelX,
            travelY,
            length: 90 + Math.random() * 130,
            bright: Math.random() > 0.78,
          },
        ]);
        scheduleShootingStar();
      }, 1100 + Math.random() * 3700);
    };

    scheduleShootingStar();
    return () => {
      isMounted = false;
      window.clearTimeout(nextSpawnTimeout);
      removalTimeouts.forEach((timeoutId) => window.clearTimeout(timeoutId));
    };
  }, []);

  return (
    <div className="nexus-loading-screen" role="status" aria-live="polite" aria-busy="true">
      <div className="nexus-loading-space" aria-hidden="true">
        <div className="nexus-loading-nebula nexus-loading-nebula-one" />
        <div className="nexus-loading-nebula nexus-loading-nebula-two" />
        <div className="nexus-loading-galaxy" />
        <div className="nexus-loading-starfield nexus-loading-stars-distant" />
        <div className="nexus-loading-starfield nexus-loading-stars-mid" />
        <div className="nexus-loading-starfield nexus-loading-stars-near" />
        <div className="nexus-loading-dust" />
        {shootingStars.map((star) => (
          <span
            key={star.id}
            className={`nexus-loading-shooting-star${star.bright ? " bright" : ""}`}
            style={{
              "--star-top": `${star.top}%`,
              "--star-left": `${star.left}%`,
              "--star-angle": `${star.angle}deg`,
              "--star-travel-x": `${star.travelX}vw`,
              "--star-travel-y": `${star.travelY}vh`,
              "--star-duration": `${star.duration}ms`,
              "--star-length": `${star.length}px`,
            }}
          />
        ))}
      </div>
      <div className="nexus-loading-content">
        <div className="nexus-loading-mark" aria-hidden="true">
          <div className="nexus-loading-halo" />
          <div className="nexus-loading-ring" />
          <div className="nexus-loading-orbit">
            <span />
          </div>
          <div className="nexus-loading-core">N</div>
        </div>
        <div className="nexus-loading-brand">LuxNexus</div>
        <p className="nexus-loading-message">
          {hasCustomMessage ? message : loadingMessages[messageIndex]}
        </p>
        <div className="nexus-loading-progress" aria-hidden="true">
          <span />
        </div>
        <div className="nexus-loading-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}
