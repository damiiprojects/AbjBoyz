const express = require('express');
const router = express.Router();
const supabase = require('../config/db');
const authMiddleware = require('../config/authMiddleware');

const FINE_PER_EVIDENCE_POINT = 50_000;

router.get('/me', authMiddleware, async (req, res) => {
    try {
        const { data: player, error: playerErr } = await supabase
            .from('players')
            .select('id, device_id, gender, godfather_path, wallet_balance, reputation, job_rank, account_frozen')
            .eq('id', req.playerId)
            .single();
        if (playerErr) throw playerErr;

        const { data: skills, error: skillsErr } = await supabase
            .from('player_skills')
            .select('skill_name, level')
            .eq('player_id', req.playerId);
        if (skillsErr) throw skillsErr;

        const { data: evidenceRows, error: evidenceErr } = await supabase
            .from('evidence_log')
            .select('weight')
            .eq('player_id', req.playerId)
            .eq('cleared', false);
        if (evidenceErr) throw evidenceErr;

        const unclearedEvidence = evidenceRows.reduce((sum, r) => sum + r.weight, 0);

        res.json({ ...player, skills, uncleared_evidence: unclearedEvidence });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'failed to load profile' });
    }
});

// "The hunch" mechanic — pay to clear evidence while laying low
router.post('/pay-fine', authMiddleware, async (req, res) => {
    try {
        const { data, error } = await supabase.rpc('pay_efcc_fine', {
            p_player_id: req.playerId,
            p_fine_per_point: FINE_PER_EVIDENCE_POINT,
        });
        if (error) throw error;
        if (data.error) return res.status(402).json(data);

        res.json({ ...data, note: 'EFCC calls it a hunch — but it resurfaces if you get caught again' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'fine payment failed' });
    }
});

module.exports = router;
