// Security review S5: in production the API refuses to start when
// JWT_SECRET is missing or shorter than 32 characters (anyone who knows or
// guesses the secret can sign a token for any account). Development and
// tests are not checked. Pure; app.js exits on a problem.

export const MIN_JWT_SECRET_LENGTH = 32;

export const jwtSecretProblem = (env = process.env) => {
  if (env.NODE_ENV !== "production") return null;
  const secret = env.JWT_SECRET;
  if (!secret || !secret.trim()) return "JWT_SECRET is not set.";
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    return `JWT_SECRET is too short (${secret.length} characters; at least ${MIN_JWT_SECRET_LENGTH} are needed).`;
  }
  return null;
};
