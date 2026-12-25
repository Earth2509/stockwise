import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireAdmin } from '../auth/authorization.js';
import { isNewPassword, normalizeEmail } from '../auth/credentials.js';
import { isText, parseId, parsePagination } from '../validation.js';
import { createUser, getUser, listUsers, updateUser, UserError } from './service.js';

const roles = ['admin', 'manager', 'staff'];

function hasFields(body, allowed) {
  return body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).length > 0 && Object.keys(body).every((key) => allowed.includes(key));
}

function profileFields(body) {
  const fields = {};
  if (Object.hasOwn(body, 'email')) {
    fields.email = normalizeEmail(body.email);
    if (!fields.email) throw new UserError(400, 'Invalid email');
  }
  if (Object.hasOwn(body, 'name')) {
    const name = typeof body.name === 'string' ? body.name.trim() : body.name;
    if (name !== null && !isText(name, 120)) throw new UserError(400, 'Invalid name');
    fields.name = name;
  }
  return fields;
}

export const usersRouter = Router();
usersRouter.use(authenticate, requireAdmin);

usersRouter.param('id', (request, response, next, value) => {
  const id = parseId(value);
  if (id === null) return response.status(400).json({ error: 'Invalid user ID' });
  request.userId = id;
  return next();
});

usersRouter.get('/', async (request, response) => {
  const page = parsePagination(request.query);
  if (!page) return response.status(400).json({ error: 'Invalid limit or offset' });
  const users = await listUsers(page);
  return response.json({ users });
});

usersRouter.get('/:id', async (request, response) => {
  const user = await getUser(request.userId);
  if (!user) return response.status(404).json({ error: 'User not found' });
  return response.json({ user });
});

usersRouter.post('/', async (request, response) => {
  const { body } = request;
  if (!hasFields(body, ['name', 'email', 'password', 'role']) || !isNewPassword(body.password)) {
    return response.status(400).json({ error: 'Supply an email and a valid password with optional name and role' });
  }
  const profile = profileFields(body);
  const { role = 'staff' } = body;
  if (!profile.email || !roles.includes(role)) {
    return response.status(400).json({ error: 'A valid email and role are required' });
  }
  const user = await createUser(request.user.id, { ...profile, password: body.password, role });
  return response.location(`/api/users/${user.id}`).status(201).json({ user });
});

usersRouter.patch('/:id', async (request, response) => {
  if (!hasFields(request.body, ['name', 'email'])) {
    return response.status(400).json({ error: 'Supply only a name or email' });
  }
  const user = await updateUser(request.user.id, request.userId, profileFields(request.body));
  return response.json({ user });
});

usersRouter.patch('/:id/role', async (request, response) => {
  if (!hasFields(request.body, ['role']) || !roles.includes(request.body.role)) {
    return response.status(400).json({ error: 'Supply only a valid role' });
  }
  const user = await updateUser(request.user.id, request.userId, { role: request.body.role });
  return response.json({ user });
});

usersRouter.patch('/:id/status', async (request, response) => {
  if (!hasFields(request.body, ['isActive']) || typeof request.body.isActive !== 'boolean') {
    return response.status(400).json({ error: 'Supply only a boolean isActive value' });
  }
  const user = await updateUser(request.user.id, request.userId, { isActive: request.body.isActive });
  return response.json({ user });
});

usersRouter.use((error, _request, response, next) => {
  if (error instanceof UserError) return response.status(error.status).json({ error: error.message });
  if (error.code === '23505' && error.constraint === 'users_email_key') {
    return response.status(409).json({ error: 'Email already exists' });
  }
  return next(error);
});
