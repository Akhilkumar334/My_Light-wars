// Camera management via Browser MediaDevices API (no ARCore/ARKit required)

const QUALITY_PRESETS = {
  eco: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
  balanced: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  high: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
};

export function checkCameraSupport() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'Browser environment unavailable.' };
  }

  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '[::1]';

  if (!window.isSecureContext && !isLocalhost) {
    return {
      supported: false,
      reason:
        'Camera access requires a secure HTTPS connection (except on localhost). Open this app over HTTPS to enable the camera.',
    };
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      reason:
        'Your browser does not support camera access (MediaDevices.getUserMedia unavailable). Try Chrome, Safari, or Firefox on a modern mobile browser.',
    };
  }

  return { supported: true, reason: null };
}

export async function listVideoCameras() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  } catch {
    return [];
  }
}

export async function requestCameraStream({
  facingMode = 'environment',
  deviceId = null,
  quality = 'balanced',
} = {}) {
  const support = checkCameraSupport();
  if (!support.supported) {
    const err = new Error(support.reason);
    err.code = 'UNSUPPORTED';
    throw err;
  }

  const preset = QUALITY_PRESETS[quality] || QUALITY_PRESETS.balanced;

  const videoConstraints = deviceId
    ? { deviceId: { exact: deviceId }, ...preset }
    : { facingMode: { ideal: facingMode }, ...preset };

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false,
    });
    return stream;
  } catch (err) {
    // Fallback to bare { video: true } if exact/ideal constraints fail on older Android devices
    if (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError') {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: false,
      });
    }
    throw err;
  }
}

export function stopCameraStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore stop errors
      }
    });
  } catch {
    // ignore
  }
}

export function formatCameraError(err) {
  if (!err) return 'Unable to access camera.';
  if (err.code === 'UNSUPPORTED') return err.message;
  switch (err.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Please allow camera access in your browser site settings and tap Retry.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was detected on this device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera is currently in use by another application. Close other camera apps and tap Retry.';
    case 'AbortError':
      return 'Camera startup was interrupted. Please tap Retry.';
    case 'SecurityError':
      return 'Camera blocked by browser security policy. Make sure you are using HTTPS.';
    default:
      return err.message || 'Failed to initialize camera stream.';
  }
}
