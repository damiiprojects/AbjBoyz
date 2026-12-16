const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const supabase = require('../config/db');
const godfatherPaths = require('../config/godfatherPaths');
const { rollGodfatherPath } = require('../config/weightedRoll');

const JWT_SECRET = process.env.JWT_SECRET;

// POST /api/auth/preview-roll
// Rolls a Godfather path from the correct gender pool, server-side, without
// creating an account. Returns a short-lived signed roll_token binding this
// exact path to this exact gender — the client sends both back to lock in.
router.post('/preview-roll', (req, res) => {
    const { gender } = req.body;
    if (!gender || !['male', 'female'].includes(gender)) {
        return res.status(400).json({ error: 'gender must be male or female' });
    }

    const pool = godfatherPaths[gender];
    const rolledPath = rollGodfatherPath(pool);
    const pathConfig = pool[rolledPath];

    const rollToken = jwt.sign({ path: rolledPath, gender }, JWT_SECRET, { expiresIn: '10m' });

    res.json({
        path: rolledPath,
        label: pathConfig.label,
        starting_wallet: pathConfig.starting_wallet,
        roll_token: rollToken,
    });
});

// POST /api/auth/device-login
router.post('/device-login', async (req, res) => {
    const { device_id, gender, chosen_path, roll_token } = req.body;

    if (!device_id) {
        return res.status(400).json({ error: 'device_id is required' });
    }

    try {
        const { data: existing, error: lookupErr } = await supabase
            .from('players')
            .select('*')
            .eq('device_id', device_id)
            .maybeSingle();

        if (lookupErr) throw lookupErr;

        if (existing) {
            await supabase
                .from('players')
                .update({ last_active_at: new Date().toISOString() })
                .eq('id', existing.id);

            const token = jwt.sign({ playerId: existing.id }, JWT_SECRET, { expiresIn: '365d' });
            return res.json({ token, is_new: false, player: existing });
        }

        if (!gender || !['male', 'female'].includes(gender)) {
            return res.status(400).json({ error: 'gender is required for a new account' });
        }
        if (!chosen_path || !roll_token) {
            return res.status(400).json({ error: 'chosen_path and roll_token are required — roll first via preview-roll' });
        }

        let decoded;
        try {
            decoded = jwt.verify(roll_token, JWT_SECRET);
        } catch {
            return res.status(400).json({ error: 'roll_token is invalid or expired — roll again' });
        }
        if (decoded.path !== chosen_path || decoded.gender !== gender) {
            return res.status(400).json({ error: 'chosen_path/gender does not match what was actually rolled' });
        }

        const pathConfig = godfatherPaths[gender] && godfatherPaths[gender][chosen_path];
        if (!pathConfig) {
            return res.status(400).json({ error: 'unknown godfather path for this gender' });
        }

        const { data: inserted, error: insertErr } = await supabase
            .from('players')
            .insert({
                device_id,
                gender,
                godfather_path: chosen_path,
                wallet_balance: pathConfig.starting_wallet,
            })
            .select()
            .single();

        if (insertErr) throw insertErr;

        const token = jwt.sign({ playerId: inserted.id }, JWT_SECRET, { expiresIn: '365d' });

        res.status(201).json({
            token,
            is_new: true,
            player: { ...inserted, godfather_label: pathConfig.label },
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'device login failed' });
    }
});

module.exports = router;
