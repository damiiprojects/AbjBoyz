// Paths are split by gender — each pool's weights sum to 100 independently.
// Worst path = highest weight, best path = lowest weight — getting put on by
// someone powerful is meant to be rare. This is where "who you know"
// mechanically shapes what you're good at.

module.exports = {
    male: {
        senator_son: {
            label: "The Senator's Son",
            weight: 2,
            starting_wallet: 25_000_000,
            skill_affinity: { hacking: 1.3, sabotage: 1.5, street_muscle: 0.5, smooth_talk: 1.4 },
        },
        nepo_musician: {
            label: "The Nepo Musician",
            weight: 5,
            starting_wallet: 18_000_000,
            skill_affinity: { hacking: 0.6, sabotage: 1.0, street_muscle: 0.5, smooth_talk: 1.7 },
        },
        yahoo_protege: {
            label: "The Yahoo Kingpin's Protégé",
            weight: 8,
            starting_wallet: 5_000_000,
            skill_affinity: { hacking: 1.6, sabotage: 0.9, street_muscle: 0.7, smooth_talk: 1.1 },
        },
        middle_class_maniac: {
            label: "The Middle Class Maniac",
            weight: 10,
            starting_wallet: 2_000_000,
            skill_affinity: { hacking: 0.6, sabotage: 1.4, street_muscle: 1.3, smooth_talk: 0.7 },
        },
        area_boy: {
            label: "The Area Godfather's Runner",
            weight: 75,
            starting_wallet: 500_000,
            skill_affinity: { hacking: 0.4, sabotage: 1.0, street_muscle: 1.7, smooth_talk: 0.9 },
        },
    },

    female: {
        politician_daughter: {
            label: "The Politician's Daughter",
            weight: 2,
            starting_wallet: 25_000_000,
            skill_affinity: { hacking: 1.2, sabotage: 1.5, street_muscle: 0.5, smooth_talk: 1.4 },
        },
        sugar_daddies: {
            label: "Sugar Daddies",
            weight: 5,
            starting_wallet: 18_000_000,
            skill_affinity: { hacking: 0.5, sabotage: 0.9, street_muscle: 0.4, smooth_talk: 1.7 },
        },
        yahoo_boy_gf: {
            label: "The Yahoo Boy's GF",
            weight: 8,
            starting_wallet: 5_000_000,
            skill_affinity: { hacking: 1.2, sabotage: 0.8, street_muscle: 0.5, smooth_talk: 1.3 },
        },
        the_secretary: {
            label: "The Secretary",
            weight: 10,
            starting_wallet: 2_000_000,
            skill_affinity: { hacking: 0.6, sabotage: 1.1, street_muscle: 0.4, smooth_talk: 1.3 },
        },
        lapo_nerd: {
            label: "The Lapo Nerd",
            weight: 75,
            starting_wallet: 500_000,
            // broke, but actually sharp with tech — the twist on this path
            skill_affinity: { hacking: 1.3, sabotage: 0.6, street_muscle: 0.3, smooth_talk: 0.6 },
        },
    },
};
