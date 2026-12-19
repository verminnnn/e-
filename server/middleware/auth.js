const { publicClient, userClient } = require('../services/supabase');

async function requireAuth(req, res, next) {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
  try {
    const { data, error } = await publicClient.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    req.user = data.user;
    req.supabase = userClient(token);
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { requireAuth };
