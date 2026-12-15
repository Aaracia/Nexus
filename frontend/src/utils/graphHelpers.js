export const NODE_COLORS = {
  person: '#3b82f6',
  email: '#10b981',
  username: '#8b5cf6',
  phone: '#06b6d4',
  location: '#ec4899',
  social_profile: '#f43f5e',
  url: '#f97316',
};

export const NODE_ICONS = {
  person: '👤',
  email: '✉️',
  username: '🏷️',
  phone: '📱',
  location: '📍',
  social_profile: '💬',
  url: '🔗',
};

/**
 * Calculate Bezier control points for a smooth curved edge between two nodes.
 * The curve bows perpendicularly to the direct line between nodes.
 */
export function calculateBezierControlPoints(sx, sy, tx, ty) {
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist === 0) return [sx, sy, tx, ty];
  const curvature = Math.min(dist * 0.3, 80);
  const nx = (-dy / dist) * curvature;
  const ny = (dx / dist) * curvature;
  return [
    sx + dx * 0.25 + nx,
    sy + dy * 0.25 + ny,
    sx + dx * 0.75 + nx,
    sy + dy * 0.75 + ny,
  ];
}

/**
 * Get the midpoint of a cubic Bezier curve at t=0.5
 */
export function getBezierMidpoint(sx, sy, cp1x, cp1y, cp2x, cp2y, tx, ty) {
  const t = 0.5;
  const mt = 1 - t;
  const x = mt * mt * mt * sx + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * tx;
  const y = mt * mt * mt * sy + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * ty;
  return { x, y };
}

/**
 * Get the tangent angle at the end of a Bezier curve (for arrowheads).
 */
export function getBezierEndAngle(cp2x, cp2y, tx, ty) {
  return Math.atan2(ty - cp2y, tx - cp2x);
}

/**
 * Convert screen (mouse) coordinates to world coordinates
 */
export function screenToWorld(sx, sy, offsetX, offsetY, scale) {
  return {
    x: (sx - offsetX) / scale,
    y: (sy - offsetY) / scale,
  };
}

/**
 * Check if point (px, py) is inside rectangle (rx, ry, rw, rh)
 */
export function isPointInRect(px, py, rx, ry, rw, rh) {
  return px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;
}

/**
 * Format a date string as relative time (e.g. "5m ago", "2h ago", "3d ago")
 */
export function formatRelativeTime(isoString) {
  if (!isoString) return 'unknown';
  const diff = Date.now() - new Date(isoString).getTime();
  if (diff < 0) return 'just now';
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/**
 * Get a human-readable label for a node type
 */
export function getNodeTypeLabel(type) {
  const labels = {
    person: 'Person',
    email: 'Email',
    username: 'Username',
    phone: 'Phone',
    location: 'Location',
    social_profile: 'Social Profile',
    url: 'URL',
  };
  return labels[type] || type;
}

/**
 * Get color for a confidence value
 */
export function getConfidenceColor(confidence) {
  if (confidence >= 0.8) return '#10b981';
  if (confidence >= 0.5) return '#f59e0b';
  return '#ef4444';
}
