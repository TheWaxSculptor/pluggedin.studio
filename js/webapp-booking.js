// Booking Module for PluggedIn Web App

class BookingManager {
    constructor() {
        this.selectedStudio = null;
        this.selectedDate = null;
        this.selectedTimeSlot = null;
        this.bookingData = {};
        this.init();
    }

    init() {
        this.setupEventListeners();
    }

    setupEventListeners() {
        // Listen for booking initiation from studios module
        document.addEventListener('initiate-booking', (e) => {
            this.startBookingFlow(e.detail.studio);
        });
    }

    startBookingFlow(studio) {
        if (this.submitting) return;
        if (!window.sessionPlanner.info(studio,1).length) return utils.showNotification('Contact the host for an extended booking.', 'info');
        const price = Number(studio?.price ?? studio?.hourly_rate ?? studio?.price_per_hour);
        if (!studio?.id || !Number.isFinite(price) || price <= 0) {
            utils.showNotification('Contact the studio for a rate before booking.', 'info');
            return;
        }
        this.hideBookingModal();
        this.selectedStudio = { ...studio, price };
        this.showBookingModal();
    }

    localDay(date = new Date()) {
        return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,10);
    }

    showBookingModal() {
        // Create booking modal dynamically
        const existingModal = document.getElementById('bookingModal');
        if (existingModal) {
            existingModal.remove();
        }

        const modal = this.createBookingModal();
        document.body.appendChild(modal);
        
        // Show the modal
        setTimeout(() => {
            modal.classList.remove('hidden');
        }, 10);

        const params = new URLSearchParams(location.search);
        const desired = params.get('studio') === String(this.selectedStudio.id) ? Number(params.get('hours')) : 0;
        const info = window.sessionPlanner.info(this.selectedStudio,desired || 1);
        const select = document.getElementById('duration');
        for (const option of select.options) if (option.value) option.disabled = Number(option.value) < info.minimum;
        if (desired && info.length) select.value = String(info.length);
        this.setupBookingEventListeners();
        this.loadAvailableSlots();
    }

    createBookingModal() {
        const modal = document.createElement('div');
        modal.id = 'bookingModal';
        modal.className = 'hidden fixed inset-0 z-50 flex items-center justify-center p-4 booking-modal-backdrop';
        
        modal.innerHTML = `
            <div class="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl overflow-hidden shadow-2xl booking-modal-content">
                <div class="flex flex-col md:flex-row h-full">
                    <!-- Left: Studio Preview (Premium) -->
                    <div class="w-full md:w-5/12 bg-black p-8 text-white flex flex-col justify-between relative overflow-hidden">
                        <div class="absolute inset-0 opacity-20">
                            <img src="${this.selectedStudio.image || 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=1000&q=80'}" class="w-full h-full object-cover">
                        </div>
                        <div class="relative z-10">
                            <div class="inline-block px-3 py-1 bg-white/10 backdrop-blur-md rounded-full text-[10px] font-black uppercase tracking-widest mb-4 border border-white/20">Reservation</div>
                            <h3 class="text-4xl font-black mb-2 leading-none">${this.selectedStudio.name}</h3>
                            <p class="text-gray-400 text-xs mb-6 flex items-center font-medium">
                                <i class="fas fa-map-marker-alt mr-2 text-white/50"></i> ${this.selectedStudio.location || 'Studio Location'}
                            </p>
                        </div>
                        
                        <div class="relative z-10 space-y-4">
                            <div class="flex items-center justify-between py-4 border-t border-white/10">
                                <span class="text-white/50 text-xs font-bold uppercase tracking-wider">Hourly Rate</span>
                                <span class="font-black text-2xl">${utils.formatCurrency(this.selectedStudio.price || 0)}</span>
                            </div>
                        </div>
                    </div>

                    <!-- Right: Booking Form -->
                    <div class="w-full md:w-7/12 p-10 max-h-[90vh] overflow-y-auto">
                        <div class="flex justify-between items-center mb-8">
                            <h4 class="text-2xl font-black tracking-tight uppercase">Configure Session</h4>
                            <button id="closeBookingModal" class="p-2 text-gray-400 hover:text-black dark:hover:text-white transition-colors">
                                <i class="fas fa-times text-xl"></i>
                            </button>
                        </div>
                        
                        <form id="bookingForm" class="space-y-8">
                            <div class="text-sm">
                                <div class="dawRow">${window.sessionPlanner.badges(this.selectedStudio) || 'DAWs not listed'}</div>
                                ${window.sessionPlanner.info(this.selectedStudio).engineer}
                                <p>${window.sessionPlanner.info(this.selectedStudio).minimum ? window.sessionPlanner.info(this.selectedStudio).minimum+' h minimum' : 'Minimum not listed'}</p>
                            </div>
                            <!-- Date Selection -->
                            <div class="premium-field-group">
                                <input type="date" id="bookingDate" required 
                                       class="premium-input" placeholder=" "
                                       min="${this.localDay()}">
                                <label for="bookingDate" class="premium-label italic">Select Session Date</label>
                            </div>

                            <!-- Time Selection -->
                            <div>
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-4">Request a start time (your local time)</label>
                                <div id="timeSlots" class="grid grid-cols-3 gap-3">
                                    <div class="col-span-3 text-center text-gray-400 py-10 border-2 border-dashed border-gray-100 dark:border-gray-800 rounded-2xl italic text-sm">
                                        Select a date to unlock session times
                                    </div>
                                </div>
                            </div>

                            <!-- Duration Selection -->
                            <div class="premium-field-group">
                                <select id="duration" required class="premium-input premium-select">
                                    <option value="" disabled selected>Duration of stay?</option>
                                    <option value="1">1 Hour</option>
                                    <option value="2">2 Hours</option>
                                    <option value="3">3 Hours</option>
                                    <option value="4">4 Hours</option>
                                    <option value="8">Full Day Session (8h)</option>
                                </select>
                                <label class="premium-label italic">Session Duration</label>
                            </div>

                            <!-- Notes -->
                            <div class="premium-field-group">
                                <textarea id="notes" class="premium-input h-24 py-4" placeholder=" "></textarea>
                                <label for="notes" class="premium-label italic">Special Requirements / Notes</label>
                            </div>

                            <!-- "Protect this session" Upsell -->
                            <div class="bg-gray-50 dark:bg-white/5 rounded-2xl p-6 border border-gray-200 dark:border-white/10 mb-4 group transition-all hover:bg-gray-100 dark:hover:bg-white/10">
                                <div class="flex items-start">
                                    <div class="flex items-center h-5">
                                        <input type="checkbox" id="protectSession" class="w-5 h-5 text-black dark:text-white rounded-lg border-gray-300 focus:ring-black dark:focus:ring-white transition-all cursor-pointer">
                                    </div>
                                    <div class="ml-4">
                                        <label for="protectSession" class="text-sm font-black uppercase tracking-tight flex items-center cursor-pointer">
                                            Protect This Session
                                            <span class="ml-2 px-2 py-0.5 bg-blue-500 text-white text-[8px] rounded-full">Recommended</span>
                                        </label>
                                        <p class="text-[10px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed font-medium">Add Gear Guard Pro protection for just $10.00. Covers accidental damage to studio equipment and instruments.</p>
                                        <a href="protection.html" target="_blank" class="text-[9px] text-blue-500 font-black underline mt-2 block uppercase tracking-widest">Learn more about coverage</a>
                                    </div>
                                </div>
                            </div>

                            <!-- Summary Card -->
                            <div id="bookingSummary" class="hidden p-8 rounded-3xl booking-summary-card">
                                <div id="summaryContent" class="space-y-2"></div>
                            </div>

                            <!-- Actions -->
                            <div class="flex flex-col gap-3 pt-4">
                                <button type="submit" id="confirmBooking" 
                                        class="flex-1 bg-black text-white dark:bg-white dark:text-black py-5 rounded-2xl font-black text-lg hover:scale-[1.01] active:scale-[0.99] transition-all shadow-2xl shadow-black/20 uppercase tracking-widest">
                                    Request Session
                                </button>
                                
                                ${this.selectedStudio.external_booking_url ? `
                                    <div class="relative py-2 text-center">
                                        <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-gray-100 dark:border-gray-800"></div></div>
                                        <span class="relative px-2 bg-white dark:bg-slate-900 text-[10px] font-black text-gray-400 uppercase tracking-widest">Or Booking via</span>
                                    </div>
                                    <a href="${this.selectedStudio.external_booking_url}" target="_blank" 
                                       class="flex items-center justify-center gap-2 border-2 border-gray-100 dark:border-gray-800 py-4 rounded-2xl font-bold text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-slate-800 transition-all">
                                        <i class="fas fa-calendar-alt"></i>
                                        Reserve on Calendly
                                    </a>
                                ` : ''}
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        `;

        return modal;
    }

    setupBookingEventListeners() {
        // Close modal
        const closeBtn = document.getElementById('closeBookingModal');
        const cancelBtn = document.getElementById('cancelBooking');
        
        if (closeBtn) closeBtn.addEventListener('click', () => this.hideBookingModal());
        if (cancelBtn) cancelBtn.addEventListener('click', () => this.hideBookingModal());

        // Date change
        const dateInput = document.getElementById('bookingDate');
        if (dateInput) {
            dateInput.addEventListener('change', () => this.loadAvailableSlots());
        }

        // Duration change
        const durationSelect = document.getElementById('duration');
        if (durationSelect) {
            durationSelect.addEventListener('change', () => this.refreshSlots());
        }

        // Protection change
        const protectCheckbox = document.getElementById('protectSession');
        if (protectCheckbox) {
            protectCheckbox.addEventListener('change', () => this.updateBookingSummary());
        }

        // Form submission
        const bookingForm = document.getElementById('bookingForm');
        if (bookingForm) {
            bookingForm.addEventListener('submit', (e) => this.handleBookingSubmit(e));
        }

        // Close modal when clicking outside
        const modal = document.getElementById('bookingModal');
        if (modal) {
            modal.addEventListener('click', (e) => {
                const content = modal.querySelector('.booking-modal-content');
                if (e.target === modal || (content && !content.contains(e.target))) {
                    this.hideBookingModal();
                }
            });
        }
    }

    async loadAvailableSlots() {
        const date = document.getElementById('bookingDate')?.value;
        const box = document.getElementById('timeSlots');
        const request = this.scheduleId = (this.scheduleId || 0) + 1;
        this.selectedTimeSlot = null;
        this.selectedDate = date;
        this.busy = null;
        this.updateBookingSummary();
        if (!box) return;
        if (!date || date < this.localDay()) {
            box.textContent = 'Select today or a future date.';
            return;
        }
        box.textContent = 'Checking schedule…';
        try {
            const start = new Date(date + 'T00:00:00');
            const end = new Date(date + 'T21:00:00');
            end.setTime(end.getTime() + 8*3600000);
            const {data, error} = await db.supabase.from(db.getTableName('studio_external_availability'))
                .select('start_time,end_time').eq('studio_id', this.selectedStudio.id)
                .lt('start_time', end.toISOString()).gt('end_time', start.toISOString())
                .abortSignal(AbortSignal.timeout(10000));
            if (request !== this.scheduleId) return;
            if (error || !Array.isArray(data)) throw error || new Error('Missing schedule');
            this.busy = data.map(row => [Date.parse(row.start_time), Date.parse(row.end_time)]);
            if (this.busy.some(([a,b]) => !(a < b))) throw new Error('Invalid schedule');
            this.refreshSlots();
        } catch {
            if (request !== this.scheduleId) return;
            this.busy = null;
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'col-span-3 underline';
            retry.textContent = 'Schedule unavailable. Try again';
            retry.onclick = () => this.loadAvailableSlots();
            box.replaceChildren(retry);
        }
    }

    canRequest(time, hours) {
        if (!this.busy || hours < window.sessionPlanner.info(this.selectedStudio).minimum || ![1,2,3,4,8].includes(hours)) return false;
        const start = Date.parse(this.selectedDate + 'T' + time);
        const end = start + hours*3600000;
        return start > Date.now() && !this.busy.some(([a,b]) => start < b && end > a);
    }

    refreshSlots() {
        if (!this.busy) return;
        const hours = Number(document.getElementById('duration').value || window.sessionPlanner.info(this.selectedStudio,1).length);
        const slots = Array.from({length:13}, (_, i) => {
            const time = String(i+9).padStart(2,'0') + ':00';
            const displayTime = new Date('2000-01-01T'+time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
            return {time, displayTime, isAvailable:this.canRequest(time,hours)};
        });
        if (!slots.some(s => s.time === this.selectedTimeSlot && s.isAvailable)) this.selectedTimeSlot = null;
        this.renderTimeSlots(slots);
        this.updateBookingSummary();
    }

    renderTimeSlots(slots) {
        const timeSlotsContainer = document.getElementById('timeSlots');
        if (!timeSlotsContainer) return;

        timeSlotsContainer.innerHTML = slots.map(slot => `
            <button type="button" 
                    class="time-slot-btn ${slot.time === this.selectedTimeSlot ? 'selected' : ''} py-3 px-1 text-xs font-bold border rounded-xl transition-all ${
                        slot.isAvailable 
                            ? 'border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700' 
                            : 'opacity-30 cursor-not-allowed border-transparent'
                    }" 
                    data-time="${slot.time}"
                    ${!slot.isAvailable ? 'disabled' : ''}>
                ${slot.displayTime}
            </button>
        `).join('');

        // Add click listeners to available slots
        timeSlotsContainer.querySelectorAll('.time-slot-btn:not([disabled])').forEach(button => {
            button.addEventListener('click', () => this.selectTimeSlot(button));
        });
    }

    selectTimeSlot(button) {
        // Remove previous selection
        document.querySelectorAll('.time-slot-btn').forEach(btn => {
            btn.classList.remove('selected');
        });

        // Add selection to clicked button
        button.classList.add('selected');
        
        this.selectedTimeSlot = button.dataset.time;
        this.updateBookingSummary();
    }

    updateBookingSummary() {
        const durationSelect = document.getElementById('duration');
        if (!durationSelect) return;
        
        const duration = durationSelect.value;
        const summaryContainer = document.getElementById('bookingSummary');
        const summaryContent = document.getElementById('summaryContent');

        if (!this.selectedDate || !this.selectedTimeSlot || !duration) {
            if (summaryContainer) summaryContainer.classList.add('hidden');
            return;
        }

        const startTime = new Date(`${this.selectedDate}T${this.selectedTimeSlot}`);
        const endTime = new Date(startTime.getTime() + (parseInt(duration) * 60 * 60 * 1000));
        
        const hourlyRate = this.selectedStudio.price || 0;
        const sessionCost = hourlyRate * parseInt(duration);
        
        const protectCheckbox = document.getElementById('protectSession');
        const isProtected = protectCheckbox && protectCheckbox.checked;
        const insuranceFee = isProtected ? 10 : 0;
        const totalCost = sessionCost + insuranceFee;

        if (summaryContainer && summaryContent) {
            summaryContainer.classList.remove('hidden');
            summaryContent.innerHTML = `
                <div class="flex items-center justify-between mb-4">
                    <span class="text-xs font-black text-gray-400 uppercase tracking-widest">Pricing Details</span>
                    <span class="px-2 py-0.5 bg-gray-200 dark:bg-gray-700 rounded text-[10px] font-bold uppercase tracking-tighter">Est. Total</span>
                </div>
                <div class="grid grid-cols-2 gap-y-3">
                    <div class="flex justify-between col-span-2 text-sm">
                        <span class="text-gray-500">${duration}h @ ${utils.formatCurrency(hourlyRate)}/hr</span>
                        <span class="font-bold">${utils.formatCurrency(sessionCost)}</span>
                    </div>
                    
                    ${isProtected ? `
                        <div class="flex justify-between col-span-2 text-sm text-blue-500 font-bold border-t border-blue-500/10 pt-2">
                            <span>Gear Guard Pro Protection</span>
                            <span>$10.00</span>
                        </div>
                    ` : ''}

                    <div class="col-span-2 pt-4 border-t border-black/5 dark:border-white/5 flex justify-between items-end">
                        <div class="text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                            Verified Session Total
                        </div>
                        <div class="text-3xl font-black">${utils.formatCurrency(totalCost)}</div>
                    </div>
                </div>
            `;
        }
    }

    async handleBookingSubmit(e) {
        e.preventDefault();

        if (!window.authManager || !window.authManager.isAuthenticated()) {
            utils.showNotification('Please sign in to complete booking', 'error');
            return;
        }

        const duration = document.getElementById('duration').value;
        const notes = document.getElementById('notes').value;

        if (!this.selectedDate || !this.selectedTimeSlot || !duration) {
            utils.showNotification('Please select date, time, and duration', 'error');
            return;
        }

        if (this.submitting) return;
        if (!this.canRequest(this.selectedTimeSlot, Number(duration))) {
            this.refreshSlots();
            utils.showNotification('Choose another start time.', 'error');
            return;
        }
        this.submitting = true;
        const confirmBtn = document.getElementById('confirmBooking');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.innerHTML = '<i class="fas fa-spinner animate-spin mr-2"></i> Processing...';
        }

        try {
            const startTime = new Date(`${this.selectedDate}T${this.selectedTimeSlot}`);
            const endTime = new Date(startTime.getTime() + (parseInt(duration) * 60 * 60 * 1000));
            
            const hourlyRate = this.selectedStudio.price || 0;
            const sessionCost = hourlyRate * parseInt(duration);
            
            const protectCheckbox = document.getElementById('protectSession');
            const isProtected = protectCheckbox && protectCheckbox.checked;
            const insuranceFee = isProtected ? 10 : 0;
            const totalCost = sessionCost + insuranceFee;

            const bookingData = {
                studio_id: this.selectedStudio.id,
                user_id: window.authManager.getCurrentUser().id,
                start_time: startTime.toISOString(),
                end_time: endTime.toISOString(),
                duration_hours: parseInt(duration),
                total_cost: totalCost,
                is_protected: isProtected,
                insurance_fee: insuranceFee,
                status: 'pending',
                notes: notes || null,
                created_at: new Date().toISOString()
            };

            // Create booking in database
            let booking;
            try {
                booking = await db.createBooking(bookingData);
            } catch (error) {
                // The original schema stores local clock times and a separate date.
                // Retry only a rejected insert for missing columns, never a network timeout.
                if (error.code !== 'PGRST204' || !/duration_hours|insurance_fee|is_protected|total_cost|notes/.test(error.message)) throw error;
                if (isProtected || notes.trim() || this.localDay(startTime) !== this.localDay(endTime)) {
                    utils.showNotification('This calendar accepts same-day requests without extras or notes only.', 'error');
                    return;
                }
                booking = await db.createBooking({
                    studio_id: bookingData.studio_id, user_id: bookingData.user_id, status: 'pending',
                    booking_date: this.selectedDate, start_time: this.selectedTimeSlot,
                    end_time: endTime.toTimeString().slice(0,5)
                });
            }

            // Pending requests must not block the host's external calendar.
            utils.showNotification('Booking requested successfully!', 'success');
            this.hideBookingModal();
            this.showBookingConfirmation(booking);

        } catch (error) {
            console.error('Error creating booking:', error);
            utils.showNotification('Error creating booking. Please try again.', 'error');
        } finally {
            this.submitting = false;
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = 'Request Session';
            }
        }
    }

    showBookingConfirmation(booking) {
        // Create a simple confirmation modal
        const confirmationModal = document.createElement('div');
        confirmationModal.className = 'fixed inset-0 z-[60] flex items-center justify-center p-4 booking-modal-backdrop';
        
        confirmationModal.innerHTML = `
            <div class="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-10 shadow-2xl booking-modal-content text-center">
                <div class="w-20 h-20 bg-black dark:bg-white rounded-full flex items-center justify-center mx-auto mb-6 shadow-xl">
                    <i class="fas fa-check text-white dark:text-black text-3xl"></i>
                </div>
                <h3 class="text-3xl font-black mb-4 uppercase tracking-tight">Request Sent</h3>
                <p class="text-gray-500 dark:text-gray-400 mb-8 font-medium">
                    Your session request for <span class="text-black dark:text-white font-bold">${this.selectedStudio.name}</span> has been received. You will be notified once the studio host confirms.
                </p>
                <button id="closeConfirmation" 
                        class="w-full bg-black text-white dark:bg-white dark:text-black py-4 rounded-2xl font-black uppercase tracking-widest hover:scale-[1.02] active:scale-[0.98] transition-all">
                    Got it
                </button>
            </div>
        `;

        document.body.appendChild(confirmationModal);

        // Close confirmation
        const closeBtn = confirmationModal.querySelector('#closeConfirmation');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                confirmationModal.remove();
            });
        }

        // Auto-remove after 8 seconds
        setTimeout(() => {
            if (confirmationModal.parentNode) {
                confirmationModal.remove();
            }
        }, 8000);
    }

    hideBookingModal() {
        const modal = document.getElementById('bookingModal');
        if (modal) {
            modal.remove();
        }
        
        this.scheduleId = (this.scheduleId || 0) + 1;
        this.busy = null;
        // Reset booking state
        this.selectedDate = null;
        this.selectedTimeSlot = null;
        this.bookingData = {};
    }
}

// Initialize booking manager when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.bookingManager = new BookingManager();
});
