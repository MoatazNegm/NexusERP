// Stage rules for finished records around the margin block. Pure functions: no imports, no store, no clock.
// See TASK.md for what each one must do; stub/CONTRACT.md shows how they are called.

export const BLOCK_STAGE = 'NEGATIVE_MARGIN';

const FINISHED = new Set(['INVOICED', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED']);
// Every stage name, and NEW for a new record. Any other entry status is not a stage.
const STAGES = new Set([...FINISHED,
    'NEW', 'LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN', 'IN_HOLD', 'REJECTED', 'WAITING_SUPPLIERS', 'WAITING_FACTORY',
    'DELIVERY', 'MANUFACTURING', 'MANUFACTURING_COMPLETED', 'UNDER_TEST', 'TRANSITION_TO_STOCK', 'IN_PRODUCT_HUB',
    'ISSUE_INVOICE', 'RUNNING_OUTSOURCING_CONTRACT']);
// Stages that entries may carry while the record is still blocked.
const WHILE_BLOCKED = new Set([BLOCK_STAGE, 'IN_HOLD']);
const BLOCK_MESSAGE = /^\[AUTO\] Margin Protection: Status moved from (.+?) to NEGATIVE_MARGIN$/;
const RELEASE_MESSAGE = 'Margin block manually bypassed:';

// An old stored stage may be written in another spelling.
const spelled = (stage) => typeof stage === 'string' ? stage.trim().toUpperCase().replace(/[\s-]/g, '_') : '';

export const isFinished = (stage) => FINISHED.has(spelled(stage));

// The stage to store after the automatic check has run. history: the entries as stored before this request.
export const stageOnSave = (storedStage, currentStage, checkedStage, history) => {
    if (checkedStage === BLOCK_STAGE) {
        return isFinished(storedStage) && isFinished(currentStage) ? currentStage : checkedStage;
    }
    if (storedStage === BLOCK_STAGE && currentStage === BLOCK_STAGE) {
        return stageBeforeBlock(history) ?? checkedStage;
    }
    return checkedStage;
};

// The finished stage a blocked record stood at before the block, or null.
export const stageBeforeBlock = (history) => {
    if (!Array.isArray(history)) return null;
    // Newest first, and only as far back as the block that still holds.
    for (let i = history.length - 1; i >= 0; i--) {
        const { message, status, user } = history[i] ?? {};
        const text = typeof message === 'string' ? message : '';
        if (text.startsWith(RELEASE_MESSAGE) && status !== BLOCK_STAGE) return null;
        const match = user === 'System' ? BLOCK_MESSAGE.exec(text) : null;
        const from = match ? spelled(match[1]) : undefined;
        // A move from a stage of the block itself does not start a new block.
        if (from !== undefined && !WHILE_BLOCKED.has(from)) return FINISHED.has(from) ? from : null;
        const stage = spelled(status);
        if (from === undefined && STAGES.has(stage) && !WHILE_BLOCKED.has(stage)) return null;
    }
    return null;
};
