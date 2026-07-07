import storage from '@system.storage';
import router from '@system.router';
import logic from '../../common/tracklogic.js';

/* Raw trip numbers stay in module scope; only formatted strings are UI state. */
let distanceM = 0;
let displacementM = 0;
let elapsedMs = 0;

const RATE_STEP = 0.5;
const RATE_STEP_BIG = 5;
const RATE_MAX = 9999;
const MIN_INTERVAL = 1;
const MAX_INTERVAL = 60;

export default {
    data: {
        distanceText: '0 m',
        displacementText: '0 m',
        elapsedText: '0:00',
        totalText: '0.00',
        breakdownText: '',
        rate: 0,
        surAmt: 0,
        surMin: 2,
        rateText: '0.0',
        surAmtText: '0.0',
        surMinText: '2'
    },

    onInit() {
        const _this = this;
        storage.get({
            key: 'lastTrip',
            default: '',
            success: function (value) {
                if (value) {
                    try {
                        const t = JSON.parse(value);
                        distanceM = t.distanceM || 0;
                        displacementM = t.displacementM || 0;
                        elapsedMs = t.elapsedMs || 0;
                        if (typeof t.rate === 'number') { _this.rate = t.rate; }
                        if (typeof t.surAmt === 'number') { _this.surAmt = t.surAmt; }
                        if (typeof t.surMin === 'number' && t.surMin >= MIN_INTERVAL) { _this.surMin = t.surMin; }
                    } catch (e) {
                        console.info('lastTrip parse failed');
                    }
                }
                _this.refresh();
            },
            fail: function () {
                _this.refresh();
            }
        });
    },

    refresh() {
        this.distanceText = logic.formatDistance(distanceM);
        this.displacementText = logic.formatDistance(displacementM);
        this.elapsedText = logic.formatElapsed(elapsedMs);
        this.rateText = this.rate.toFixed(1);
        this.surAmtText = this.surAmt.toFixed(1);
        this.surMinText = String(this.surMin);

        const total = logic.computePrice(distanceM, this.rate, elapsedMs, this.surAmt, this.surMin);
        this.totalText = total.toFixed(2);

        const distPart = logic.computePrice(distanceM, this.rate, 0, 0, this.surMin);
        const timePart = logic.computePrice(0, 0, elapsedMs, this.surAmt, this.surMin);
        this.breakdownText = 'DIST ' + distPart.toFixed(2) + '  +  TIME ' + timePart.toFixed(2);
    },

    persist() {
        this.refresh();
        storage.set({
            key: 'settings',
            value: JSON.stringify({ rate: this.rate, surAmt: this.surAmt, surMin: this.surMin }),
            success: function () {},
            fail: function () {}
        });
    },

    changeRate(delta) {
        let v = this.rate + delta;
        if (v < 0) { v = 0; }
        if (v > RATE_MAX) { v = RATE_MAX; }
        this.rate = v;
        this.persist();
    },
    incRate() { this.changeRate(RATE_STEP); },
    decRate() { this.changeRate(-RATE_STEP); },
    incRateBig() { this.changeRate(RATE_STEP_BIG); },
    decRateBig() { this.changeRate(-RATE_STEP_BIG); },

    changeSur(delta) {
        let v = this.surAmt + delta;
        if (v < 0) { v = 0; }
        if (v > RATE_MAX) { v = RATE_MAX; }
        this.surAmt = v;
        this.persist();
    },
    incSur() { this.changeSur(RATE_STEP); },
    decSur() { this.changeSur(-RATE_STEP); },
    incSurBig() { this.changeSur(RATE_STEP_BIG); },
    decSurBig() { this.changeSur(-RATE_STEP_BIG); },

    changeMin(delta) {
        let v = this.surMin + delta;
        if (v < MIN_INTERVAL) { v = MIN_INTERVAL; }
        if (v > MAX_INTERVAL) { v = MAX_INTERVAL; }
        this.surMin = v;
        this.persist();
    },
    incMin() { this.changeMin(1); },
    decMin() { this.changeMin(-1); },

    goHome() {
        router.replace({ uri: 'pages/index/index' });
    }
};
