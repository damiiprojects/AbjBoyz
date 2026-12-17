const express = require('express');
const router = express.Router();
const supabase = require('../config/db');
const authMiddleware = require('../config/authMiddleware');

// POST /api/bail/request — create a bail request once frozen (amount scales with evidence)
router.post('/request', authMiddleware, async (req, res) => {
    try {
        const { data: player, error: playerErr } = await supabase
            .from('players')
            .select('account_frozen')
            .eq('id', req.playerId)
            .single();
        if (playerErr) throw playerErr;

        if (!player.account_frozen) {
            return res.status(400).json({ error: 'account is not frozen, no bail needed' });
        }

        const { data: existing, error: existingErr } = await supabase
            .from('bail_requests')
            .select('*')
            .eq('player_id', req.playerId)
            .eq('is_complete', false)
            .maybeSingle();
        if (existingErr) throw existingErr;
        if (existing) return res.json(existing);

        const { data: evidenceRows, error: evidenceErr } = await supabase
            .from('evidence_log')
            .select('weight')
            .eq('player_id', req.playerId)
            .eq('cleared', false);
        if (evidenceErr) throw evidenceErr;

        const totalEvidence = evidenceRows.reduce((sum, r) => sum + r.weight, 0);
        const amountNeeded = totalEvidence * 100_000;

        const { data: inserted, error: insertErr } = await supabase
            .from('bail_requests')
            .insert({ player_id: req.playerId, amount_needed: amountNeeded })
            .select()
            .single();
        if (insertErr) throw insertErr;

        res.status(201).json(inserted);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'failed to create bail request' });
    }
});

// POST /api/bail/:id/contribute — a friend chips in, from their own wallet
router.post('/:id/contribute', authMiddleware, async (req, res) => {
    const { amount } = req.body;

    if (!Number.isInteger(amount) || amount <= 0) {
        return res.status(400).json({ error: 'amount must be a positive integer' });
    }

    try {
        // All of this runs atomically inside the Postgres function — wallet debit,
        // contribution log, bail total update, and the unfreeze-on-complete check.
        const { data, error } = await supabase.rpc('contribute_to_bail', {
            p_bail_id: req.params.id,
            p_contributor_id: req.playerId,
            p_amount: amount,
        });
        if (error) throw error;
        if (data.error) return res.status(402).json(data);

        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'contribution failed' });
    }
});

module.exports = router;
