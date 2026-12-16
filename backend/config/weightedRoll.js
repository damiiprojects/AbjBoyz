// Picks a godfather path key based on each path's `weight`.
// Higher weight = more likely. Weights don't need to sum to 100 exactly,
// this normalizes against whatever the total is.
function rollGodfatherPath(godfatherPaths) {
    const entries = Object.entries(godfatherPaths); // [ [key, config], ... ]
    const totalWeight = entries.reduce((sum, [, config]) => sum + config.weight, 0);

    let roll = Math.random() * totalWeight;
    for (const [key, config] of entries) {
        if (roll < config.weight) return key;
        roll -= config.weight;
    }
    return entries[entries.length - 1][0]; // fallback, floating point safety net
}

module.exports = { rollGodfatherPath };
