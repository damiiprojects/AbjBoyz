const jwt = require('jsonwebtoken');

module.exports = function authMiddleware(req, res, next) {
    const header = req.headers.authorization;
    if (!header) return res.status(401).json({ error: 'no token provided' });

    const token = header.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.playerId = decoded.playerId;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'invalid or expired token' });
    }
};
