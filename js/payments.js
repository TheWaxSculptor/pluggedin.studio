// Talks to the payments function. Card and bank details are only ever entered on Stripe.
window.payments = {
    async call(action, details = {}) {
        const { data, error } = await window.supabaseClient.functions.invoke('payments', { body: { action, ...details } });
        if (!error) return data;
        let message = 'Online payment is not switched on yet. Agree payment directly with your guest for now.';
        try { message = (await error.context.json()).error || message; } catch {}
        throw new Error(message);
    },
    // Sends the visitor to Stripe. Only stripe.com addresses are followed.
    async open(button, action, details, onError) {
        button.disabled = true;
        const label = button.textContent;
        button.textContent = 'Opening Stripe…';
        try {
            const { url } = await this.call(action, details);
            if (!/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(url)) throw new Error('Unexpected payment address.');
            location.href = url;
        } catch (error) {
            onError(error.message);
            button.disabled = false;
            button.textContent = label;
        }
    },
    money: cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
};
