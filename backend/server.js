require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/auth');
const playerRoutes = require('./routes/player');
const jobRoutes = require('./routes/jobs');
const bailRoutes = require('./routes/bail');

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/player', playerRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/bail', bailRoutes);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// Serve the game itself from this same backend — no separate Pages/static
// host needed. GitHub Pages kept getting stuck in a broken build state, so
// everything now lives at this one Render URL instead.
app.use(express.static(path.join(__dirname, '..', 'docs')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Abj Boyz backend running on port ${PORT}`));
