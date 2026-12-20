const { apiTokenClient } = require('../services/supabase');
const { hashProjectApiToken, isProjectApiToken } = require('../services/project-api-keys');

async function requireProjectApiToken(req, res, next) {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!isProjectApiToken(token)) {
    return res.status(401).json({ error: 'A valid e&Bot project API token is required.' });
  }

  try {
    const supabase = apiTokenClient(token);
    const { data, error } = await supabase
      .from('project_api_keys')
      .select('id, project_id, user_id')
      .eq('token_hash', hashProjectApiToken(token))
      .is('revoked_at', null)
      .maybeSingle();

    if (error) return next(error);
    if (!data) return res.status(401).json({ error: 'This API token is invalid or has been revoked.' });

    req.projectApi = { supabase, keyId: data.id, projectId: data.project_id, userId: data.user_id };
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { requireProjectApiToken };
