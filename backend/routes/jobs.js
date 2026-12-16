const express = require('express');
const router = express.Router();
const supabase = require('../config/db');
const authMiddleware = require('../config/authMiddleware');
const godfatherPaths = require('../config/godfatherPaths');

const JOB_BASE_PAYOUT = {
    hacking: 2_000_000,
    sabotage: 1_500_000,
    street_muscle: 800_000,
    smooth_talk: 1_000_000,
};
const BASE_SUCCESS_CHANCE = 0.35;

router.post('/attempt', authMiddleware, async (req, res) => {
    const { job_type, source, target_type, target_id } = req.body;

    if (!JOB_BASE_PAYOUT[job_type]) {
        return res.status(400).json({ error: 'unknown job_type' });
    }
    if (!['boss', 'freelance'].includes(source)) {
        return res.status(400).json({ error: 'source must be boss or freelance' });
    }

    try {
        const { data: player, error: playerErr } = await supabase
            .from('players')
            .select('gender, godfather_path, job_rank')
            .eq('id', req.playerId)
            .single();
        if (playerErr) throw playerErr;

        const pathConfig = godfatherPaths[player.gender] && godfatherPaths[player.gender][player.godfather_path];
        if (!pathConfig) throw new Error(`unknown path ${player.godfather_path} for gender ${player.gender}`);
        const affinity = pathConfig.skill_affinity[job_type] || 1.0;
        const basePayout = JOB_BASE_PAYOUT[job_type] * (1 + player.job_rank * 0.1);

        // All the real logic — wallet, skill, evidence, job log — happens atomically
        // inside this Postgres function, since the anon key can't run a JS-side transaction.
        const { data, error } = await supabase.rpc('attempt_job', {
            p_player_id: req.playerId,
            p_job_type: job_type,
            p_source: source,
            p_target_type: target_type,
            p_target_id: target_id || null,
            p_base_payout: Math.floor(basePayout),
            p_base_success_chance: BASE_SUCCESS_CHANCE,
            p_affinity: affinity,
        });

        if (error) throw error;
        if (data.error) return res.status(403).json(data);

        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'job attempt failed' });
    }
});

module.exports = router;
