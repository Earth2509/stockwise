export function authorize(...roles) {
  return (request, response, next) => {
    if (!request.user) return response.status(401).json({ error: 'Unauthorized' });
    if (!roles.includes(request.user.role)) return response.status(403).json({ error: 'Forbidden' });
    return next();
  };
}

export const requireAdmin = authorize('admin');
export const requireManagement = authorize('admin', 'manager');

// A null owner allows all sales. Staff queries must filter before pagination or aggregation.
export function salesOwnerId(user) {
  return user.role === 'staff' ? user.id : null;
}
