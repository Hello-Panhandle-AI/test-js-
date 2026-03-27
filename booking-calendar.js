(function () {
      "use strict";
      console.log("%cPAS Booking Calendar - Inline protected version", "color:#e5b84b;font-weight:bold");

      const FILE_UPLOAD_URL = "https://marshauto.app.n8n.cloud/webhook/dd133b7c-4957-42a7-8cc7-6a72f06666e8";
      const MAX_FILES = 100;
      const MAX_SIZE_MB_PER_FILE = 50;
      const BATCH_SIZE_MB = 15;

      const BASE_PRICE = 149;
      const MAX_DAYS_AHEAD = 30;
      const FIXED_TZ = "America/Chicago";
      const READ_URL = "https://marshauto.app.n8n.cloud/webhook/806fa44a-216a-4eb4-b125-9de3d9c53034";
      const WRITE_URL = "https://marshauto.app.n8n.cloud/webhook/616c8f6a-1ae5-41ba-9579-4cce3a101833";
      const COUPON_URL = "https://marshauto.app.n8n.cloud/webhook/06f61cdc-937d-477d-9b4a-3b0cd7141975";

      const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const SLOTS = [
        { id: "8-11", label: "8:00 AM - 11:00 AM" },
        { id: "11-2", label: "11:00 AM - 2:00 PM" },
        { id: "2-5", label: "2:00 PM - 5:00 PM" }
      ];

      let offset = 0;
      let selectedDate = null;
      let selectedSlot = null;
      let discount = 0;
      let coupon = "";
      let availability = {};
      let selectedFiles = [];

      const root = document.getElementById("pas-booking-calendar");
      if (!root) return;

      const $ = id => root.querySelector("#" + id);

      const grid = $("grid"), dow = $("dowRow"), mLabel = $("monthLabel"), mSub = $("monthSub");
      const prev = $("prevBtn"), next = $("nextBtn"), drawer = $("panhandleDrawer"), dDate = $("drawerDate");
      const sGrid = $("slotGrid"), closeD = $("drawerClose"), cancel = $("cancelBtn");
      const book = $("bookBtn"), succ = $("panhandleSuccess"), toast = $("toast");
      const submitMsg = $("submitMessage");
      const name = $("name"), email = $("email"), addr = $("address"), mls = $("mls"), terms = $("agreeTerms");
      const photosCheck = $("agreePhotos");
      const uploadZone = $("uploadZone"), dropArea = $("dropArea"), fileInput = $("photoUpload");
      const fileListEl = $("fileList"), uploadStatus = $("uploadStatus");
      const cInput = $("couponCode"), cStat = $("couponStatus"), cWrap = $("couponWrapper");
      const applyC = $("applyCouponBtn"), dRow = $("discountRow"), dTxt = $("discountText");
      const tPrice = $("totalPrice"), bPrice = $("basePrice");
      const errorDiv = $("availError");

      function isoToday() {
        const p = new Intl.DateTimeFormat("en-US", { timeZone: FIXED_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
        const m = p.reduce((a, c) => (c.type !== "literal" && (a[c.type] = c.value), a), {});
        return m.year + "-" + m.month + "-" + m.day;
      }

      function iso(y, m, d) {
        return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      }

      function pretty(str) {
        const [y, mm, dd] = str.split("-").map(Number);
        const date = new Date(y, mm - 1, dd);
        const ord = dd + (["th", "st", "nd", "rd"][(dd > 3 && dd < 21) || dd % 10 > 3 ? 0 : dd % 10]);
        return MONTHS[date.getMonth()] + " " + ord + ", " + y;
      }

      function makeEl(t, c, txt) {
        const el = document.createElement(t);
        if (c) el.className = c;
        if (txt) el.textContent = txt;
        return el;
      }

      function buildDOW() {
        dow.innerHTML = "";
        "SUN MON TUE WED THU FRI SAT".split(" ").forEach(d => dow.appendChild(makeEl("div", "dow", d)));
      }

      async function loadAvailability() {
        mSub.textContent = "Loading availability...";
        errorDiv.style.display = "none";
        const today = new Date();
        const maxDate = new Date(today);
        maxDate.setDate(maxDate.getDate() + MAX_DAYS_AHEAD);
        const currentYear = today.getFullYear().toString();
        const nextYear = maxDate.getFullYear().toString();
        const years = [currentYear];
        if (nextYear !== currentYear) years.push(nextYear);
        let loaded = false;
        let allData = {};
        for (const yr of years) {
          try {
            const url = READ_URL + "?year=" + yr;
            const r = await fetch(url);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const data = await r.json();
            console.log(`Availability for year ${yr} (GET):`, data);
            if (data && data.bookings && Array.isArray(data.bookings)) {
              loaded = true;
              const booked = {};
              data.bookings.forEach(b => {
                if (!booked[b.date]) booked[b.date] = {};
                booked[b.date][b.slot_id] = true;
              });
              for (const date in booked) {
                allData[date] = {};
                SLOTS.forEach(s => {
                  allData[date][s.id] = booked[date][s.id] ? 0 : 1;
                });
              }
            }
          } catch (e) {
            console.error(`GET failed for year ${yr}:`, e);
          }
        }
        if (loaded && Object.keys(allData).length > 0) {
          availability = allData;
          mSub.textContent = "Availability loaded";
        } else {
          errorDiv.textContent = "Unable to load real availability right now (server issue). Calendar may show incorrect slots — please try again later or contact support.";
          errorDiv.style.display = "block";
          mSub.textContent = "Availability check failed";
          availability = {};
        }
        renderCalendar();
      }

      function renderCalendar() {
        grid.innerHTML = "";
        const today = isoToday();
        const maxD = new Date();
        maxD.setDate(maxD.getDate() + MAX_DAYS_AHEAD);
        const maxIso = maxD.toISOString().slice(0, 10);
        const y = 2026;
        let m = 3 + offset;
        let yy = y;
        while (m > 12) { m -= 12; yy++; }
        mLabel.textContent = MONTHS[m - 1] + " " + yy;
        const first = new Date(yy, m - 1, 1).getDay();
        const days = new Date(yy, m, 0).getDate();
        for (let i = 0; i < first; i++) grid.appendChild(makeEl("div", "day muted"));
        for (let d = 1; d <= days; d++) {
          const dateStr = iso(yy, m, d);
          const past = dateStr < today;
          const far = dateStr > maxIso;
          let slotsLeft = 3;
          if (availability[dateStr]) {
            slotsLeft = Object.values(availability[dateStr]).reduce((a, b) => a + b, 0);
          }
          if (dateStr === today) {
            const nowHour = currentHourCT();
            slotsLeft = SLOTS.filter(s => {
              const serverAvail = availability[dateStr] ? (availability[dateStr][s.id] ?? 1) : 1;
              return serverAvail > 0 && nowHour < SLOT_CUTOFF[s.id];
            }).length;
          }
          const dayEl = makeEl("div", "day" + ((past || far) ? " muted" : ""));
          let html = `<div class="num">${d}</div>`;
          if (!past && !far) {
            html += `
          <div class="spots">${slotsLeft} left</div>
          <div class="bar"><div class="fill" style="width:${(slotsLeft / 3) * 100}%"></div></div>
        `;
          }
          dayEl.innerHTML = html;
          if (!past && !far) dayEl.onclick = () => open(dateStr);
          grid.appendChild(dayEl);
        }
        prev.disabled = offset <= 0;
        next.disabled = offset >= 5 || iso(yy, m + 1, 1) > maxIso;
      }

      function currentHourCT() {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: FIXED_TZ, hour: "numeric", hour12: false
        }).formatToParts(new Date());
        return parseInt(parts.find(p => p.type === "hour").value, 10);
      }

      const SLOT_CUTOFF = { "8-11": 11, "11-2": 14, "2-5": 17 };

      function open(date) {
        selectedDate = date;
        dDate.textContent = pretty(date);
        drawer.classList.add("open");
        sGrid.innerHTML = "";
        const isToday = date === isoToday();
        const nowHour = isToday ? currentHourCT() : -1;
        SLOTS.forEach(s => {
          const avail = availability[date] ? (availability[date][s.id] ?? 1) : 1;
          const timePassed = isToday && nowHour >= SLOT_CUTOFF[s.id];
          const btn = makeEl("button", "slotbtn", s.label);
          if (timePassed) {
            btn.disabled = true;
            btn.innerHTML += '<br><small style="color:var(--muted)">Time passed</small>';
          } else if (avail <= 0) {
            btn.disabled = true;
            btn.innerHTML += '<br><small style="color:var(--danger)">Booked</small>';
          } else {
            btn.onclick = () => {
              sGrid.querySelectorAll(".slotbtn").forEach(el => el.removeAttribute("aria-pressed"));
              btn.setAttribute("aria-pressed", "true");
              selectedSlot = s.id;
              updateBtn();
            };
          }
          sGrid.appendChild(btn);
        });
      }

      function updateBtn() {
        let reason = "";
        if (!selectedDate || !selectedSlot) reason = "Please select a date and time slot";
        else if (name.value.trim().length < 3) reason = "Please complete Agent Name";
        else if (!email.value.includes("@")) reason = "Please enter a valid email";
        else if (addr.value.trim().length < 5) reason = "Property address is incomplete";
        else if (mls.value.trim().length < 3) reason = "MLS number is incomplete";
        else if (selectedFiles.length === 0) reason = "Waiting on file upload";
        else if (!terms.checked || !photosCheck.checked) reason = "Please agree to both checkboxes";

        submitMsg.style.color = reason ? "var(--danger)" : "var(--ok)";
        submitMsg.textContent = reason || "All required fields completed.";

        const ok = !reason;
        book.disabled = !ok;
        book.textContent = ok ? `Reserve for $${BASE_PRICE - discount}` : "Complete form to reserve";
      }

      async function applyCoupon() {
        const code = cInput.value.trim().toUpperCase();
        if (!code) return;
        applyC.disabled = true;
        cStat.textContent = "Validating...";
        cWrap.classList.remove("valid", "invalid");
        try {
          const url = COUPON_URL + "?coupon=" + encodeURIComponent(code);
          const r = await fetch(url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = await r.json();
          const resp = Array.isArray(data) ? data[0] : data;
          if (resp && resp.valid === false) {
            cWrap.classList.add("invalid");
            cStat.textContent = resp.message || "Invalid or inactive coupon";
            discount = 0;
            dRow.style.display = "none";
            tPrice.textContent = "$" + BASE_PRICE;
          } else if (resp && (resp.valid || resp.discount || resp.Response || resp.Price)) {
            let discValue = 0;
            if (resp.discount) discValue = resp.discount;
            else if (resp.Response && resp.Response.includes("$")) discValue = parseInt(resp.Response.replace(/\D/g, ''), 10) || 0;
            else if (resp.Price) discValue = BASE_PRICE - resp.Price;
            else if (resp.valid && resp.amount) discValue = resp.amount;
            discount = discValue;
            coupon = code;
            cWrap.classList.add("valid");
            cStat.textContent = `Applied: ${resp.message || resp.Response || "Discount applied"}`;
            dRow.style.display = "flex";
            dTxt.textContent = "-$" + discount;
            tPrice.textContent = "$" + (BASE_PRICE - discount);
          } else {
            cWrap.classList.add("invalid");
            cStat.textContent = "Unexpected response";
            discount = 0;
            dRow.style.display = "none";
            tPrice.textContent = "$" + BASE_PRICE;
          }
        } catch (e) {
          console.error("Coupon error:", e);
          cStat.textContent = "Unable to validate coupon right now — try later";
          discount = 0;
          dRow.style.display = "none";
          tPrice.textContent = "$" + BASE_PRICE;
        }
        applyC.disabled = false;
        updateBtn();
      }

      function showButtonMessage(msg, isError = false) {
        const originalText = `Reserve for $${BASE_PRICE - discount}`;
        book.textContent = msg;
        if (isError) book.style.background = "rgba(255,107,107,.15)";
        setTimeout(() => {
          book.textContent = originalText;
          book.style.background = "";
        }, 2800);
      }

      async function uploadFilesInBatches(files) {
        const batches = [];
        let currentBatch = [];
        let currentSize = 0;
        for (const file of files) {
          if (currentSize + file.size > BATCH_SIZE_MB * 1024 * 1024) {
            batches.push(currentBatch);
            currentBatch = [];
            currentSize = 0;
          }
          currentBatch.push(file);
          currentSize += file.size;
        }
        if (currentBatch.length) batches.push(currentBatch);

        submitMsg.style.color = "var(--accent2)";
        submitMsg.textContent = `Uploading batch 1 of ${batches.length} - please wait...`;
        book.textContent = `Uploading batch 1 of ${batches.length} - please wait...`;

        for (let i = 0; i < batches.length; i++) {
          const batchForm = new FormData();
          batchForm.append("property_address", addr.value);
          batches[i].forEach(f => {
            const uploadName = f.uploadName || f.name;
            batchForm.append("data", f, uploadName);
          });

          let success = false;
          let retries = 0;
          while (!success && retries < 3) {
            try {
              await fetch(FILE_UPLOAD_URL, {
                method: "POST",
                mode: "no-cors",
                body: batchForm
              });
              success = true;
            } catch (err) {
              retries++;
              if (retries >= 3) throw new Error(`Batch ${i + 1} failed after 3 attempts`);
              submitMsg.textContent = `Retrying batch ${i + 1} (Attempt ${retries + 1}/3)...`;
              await new Promise(r => setTimeout(r, 1500));
            }
          }
          if (i + 1 < batches.length) {
            submitMsg.textContent = `Uploading batch ${i + 2} of ${batches.length} - please wait...`;
            book.textContent = `Uploading batch ${i + 2} of ${batches.length} - please wait...`;
          }
        }
        submitMsg.style.color = "var(--ok)";
        submitMsg.textContent = "All photos uploaded — reserving slot!";
        book.textContent = "All photos uploaded — reserving slot…";
        return true;
      }

      book.onclick = async () => {
        if (!selectedDate) return showButtonMessage("Please select a date", true);
        if (!selectedSlot) return showButtonMessage("Please select a time slot", true);
        if (name.value.trim().length < 3) return showButtonMessage("Full name is incomplete", true);
        if (!email.value.includes("@")) return showButtonMessage("Valid email required", true);
        if (addr.value.trim().length < 5) return showButtonMessage("Property address incomplete", true);
        if (mls.value.trim().length < 3) return showButtonMessage("MLS number incomplete", true);
        if (!terms.checked || !photosCheck.checked) return showButtonMessage("Please agree to both checkboxes", true);
        if (selectedFiles.length === 0) return showButtonMessage("Please upload at least one photo", true);

        book.disabled = true;
        book.classList.add("loading");
        book.textContent = "Uploading photos…";

        const slotEl = sGrid.querySelector("[aria-pressed='true']");
        let slotTxt = slotEl ? slotEl.textContent.trim().split('\n')[0].trim() : "";
        slotTxt = slotTxt.replace(/ - /g, ' – ');

        try {
          await uploadFilesInBatches(selectedFiles);

          const formData = new FormData();
          formData.append("type", "production_slot_booking");
          formData.append("date", dDate.textContent);
          formData.append("slot", slotTxt);
          formData.append("agent_name", name.value);
          formData.append("agent_email", email.value);
          formData.append("property_address", addr.value);
          formData.append("mls_number", mls.value);
          formData.append("notes", $("notes").value || "");
          formData.append("coupon", coupon || "");
          formData.append("discount", discount.toString());
          formData.append("terms_agreed", terms.checked.toString());
          formData.append("photos_confirmed", photosCheck.checked.toString());

          await fetch(WRITE_URL, {
            method: "POST",
            mode: "no-cors",
            body: formData
          });

          succ.innerHTML = `
<div class="sHead">
  <img src="https://assets.cdn.filesafe.space/G4lJBH5F8UKeWxom8RCy/media/6877e70f6c565e670720cbba.png" class="logo" style="width:180px;">
  <p class="kicker">SUBMISSION RECEIVED</p>
  <h3 class="headline">You’re booked.</h3>
  <p class="sub">Your production slot has been reserved for ${pretty(selectedDate)}, ${slotTxt}. All photos were uploaded successfully.</p>
</div>
<div class="sBody">
  <div class="summaryBox">
    <div class="summaryRow"><span class="summaryKey">Booked Date</span><span class="summaryVal">${pretty(selectedDate)}</span></div>
    <div class="summaryRow"><span class="summaryKey">Time Window</span><span class="summaryVal">${slotTxt}</span></div>
    <div class="summaryRow"><span class="summaryKey">Photos Uploaded</span><span class="summaryVal">${selectedFiles.length}</span></div>
    <div class="summaryRow"><span class="summaryKey">Coupon Applied</span><span class="summaryVal">${coupon || 'None'}</span></div>
  </div>
  <div class="panelCard">
    <h4>WHAT HAPPENS NEXT</h4>
    <p>You’ll receive a confirmation email shortly. Thank you for choosing Panhandle AI Solutions.</p>
  </div>
</div>
<div class="sFoot">
  <a href="https://www.panhandleaisolutions.com/terms" target="_blank" rel="noopener noreferrer">Terms & Conditions</a>
  <a href="https://www.panhandleaisolutions.com/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
</div>`;

          succ.classList.add("is-visible");
          document.getElementById("calendarCard").style.display = "none";
          drawer.classList.remove("open");
          succ.scrollIntoView({ behavior: "smooth" });

          if (toast) {
            toast.innerHTML = '<strong style="color:#3ddc97">Success — Order & Photos Sent</strong>';
            toast.classList.add("show");
            setTimeout(() => toast.classList.remove("show"), 5000);
          }

          selectedFiles = [];
          renderFileList();

        } catch (e) {
          console.error(e);
          showButtonMessage("Submission failed. Please try again or contact support.", true);
        } finally {
          book.classList.remove("loading");
          book.disabled = false;
          book.textContent = `Reserve for $${BASE_PRICE - discount}`;
        }
      };

      // File upload functions (kept exactly as before)
      function formatBytes(bytes) {
        if (bytes === 0) return "0 Bytes";
        const k = 1024;
        const sizes = ["Bytes", "KB", "MB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
      }

      async function createOptimizedThumbnail(file) {
        return new Promise((resolve) => {
          const img = new Image();
          img.src = URL.createObjectURL(file);
          img.onload = () => {
            const canvas = document.createElement("canvas");
            const MAX_DIM = 64;
            let { width, height } = img;
            if (width > height) {
              if (width > MAX_DIM) { height *= MAX_DIM / width; width = MAX_DIM; }
            } else {
              if (height > MAX_DIM) { width *= MAX_DIM / height; height = MAX_DIM; }
            }
            canvas.width = width; canvas.height = height;
            canvas.getContext("2d").drawImage(img, 0, 0, width, height);
            canvas.toBlob((blob) => {
              URL.revokeObjectURL(img.src);
              resolve(URL.createObjectURL(blob));
            }, "image/jpeg", 0.6);
          };
          img.onerror = () => { URL.revokeObjectURL(img.src); resolve(null); };
        });
      }

      async function createFileItem(file, index) {
        const item = document.createElement("div");
        item.className = "file-item";
        item.dataset.index = index;
        const thumb = document.createElement("img");
        thumb.className = "thumbnail";
        const thumbUrl = await createOptimizedThumbnail(file);
        if (thumbUrl) thumb.src = thumbUrl;
        item.dataset.thumbUrl = thumbUrl;
        const info = document.createElement("div");
        info.className = "file-info";
        info.innerHTML = `
      <div class="file-name">${file.name}</div>
      <div class="file-size">${formatBytes(file.size)}</div>
    `;
        const removeBtn = document.createElement("button");
        removeBtn.className = "remove-btn";
        removeBtn.textContent = "×";
        removeBtn.onclick = () => {
          if (item.dataset.thumbUrl) URL.revokeObjectURL(item.dataset.thumbUrl);
          item.remove();
          selectedFiles.splice(index, 1);
          Array.from(fileListEl.children).forEach((child, i) => {
            child.dataset.index = i;
          });
          updateBtn();
        };
        item.append(thumb, info, removeBtn);
        return item;
      }

      async function renderFileList() {
        fileListEl.innerHTML = "";
        for (let i = 0; i < selectedFiles.length; i++) {
          const item = await createFileItem(selectedFiles[i], i);
          fileListEl.appendChild(item);
        }
        fileListEl.style.display = selectedFiles.length === 0 ? "none" : "flex";
      }

      async function validateAndAddFiles(files) {
        uploadStatus.className = "upload-status";
        let added = 0;
        let errors = [];
        const existingNames = new Set(selectedFiles.map(f => f.uploadName || f.name));
        for (let file of Array.from(files)) {
          if (!file.type.startsWith("image/")) {
            errors.push(`${file.name} is not an image`);
            continue;
          }
          if (file.size > MAX_SIZE_MB_PER_FILE * 1024 * 1024) {
            errors.push(`${file.name} exceeds ${MAX_SIZE_MB_PER_FILE} MB`);
            continue;
          }
          if (selectedFiles.length >= MAX_FILES) {
            errors.push(`Maximum ${MAX_FILES} files reached`);
            break;
          }
          let finalName = file.name;
          let counter = 1;
          while (existingNames.has(finalName)) {
            const parts = file.name.split('.');
            const ext = parts.length > 1 ? '.' + parts.pop() : '';
            const base = parts.join('.');
            finalName = `${base}-${counter}${ext}`;
            counter++;
          }
          existingNames.add(finalName);
          file.uploadName = finalName;
          selectedFiles.push(file);
          added++;
        }
        if (added > 0) {
          for (let i = selectedFiles.length - added; i < selectedFiles.length; i++) {
            const item = await createFileItem(selectedFiles[i], i);
            fileListEl.appendChild(item);
          }
          fileListEl.style.display = "flex";
        }
        if (errors.length > 0) {
          uploadStatus.classList.add("error");
          uploadStatus.textContent = errors[0];
        } else if (added > 0) {
          uploadStatus.classList.add("success");
          uploadStatus.textContent = `Added ${added} file${added > 1 ? 's' : ''}`;
          setTimeout(() => { if (uploadStatus.textContent.includes("Added")) uploadStatus.textContent = ""; }, 1800);
        }
        updateBtn();
      }

      function setupFileUpload() {
        dropArea.onclick = (e) => {
          if (e.target.classList.contains("browse-link") || e.target === dropArea) {
            fileInput.click();
          }
        };
        fileInput.onchange = (e) => {
          if (e.target.files && e.target.files.length > 0) {
            validateAndAddFiles(e.target.files);
            fileInput.value = "";
          }
        };
        dropArea.ondragover = (e) => {
          e.preventDefault();
          uploadZone.classList.add("dragover");
        };
        dropArea.ondragleave = () => uploadZone.classList.remove("dragover");
        dropArea.ondrop = (e) => {
          e.preventDefault();
          uploadZone.classList.remove("dragover");
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            validateAndAddFiles(e.dataTransfer.files);
          }
        };
      }

      setupFileUpload();

      // Events
      prev.onclick = () => { if (!prev.disabled) { offset--; renderCalendar(); } };
      next.onclick = () => { if (!next.disabled) { offset++; renderCalendar(); } };
      closeD.onclick = cancel.onclick = () => drawer.classList.remove("open");
      applyC.onclick = applyCoupon;
      [name, email, addr, mls, terms, photosCheck].forEach(el => el.oninput = updateBtn);

      bPrice.textContent = tPrice.textContent = "$" + BASE_PRICE;
      buildDOW();
      loadAvailability();

      console.log("%c✅ PAS Booking Calendar initialized successfully (inline protected version)", "color:#3ddc97;font-weight:bold");
    })();
