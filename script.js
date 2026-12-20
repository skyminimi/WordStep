(() => {
  "use strict";

  const STORAGE_KEY = "wordstep_data_v2";
  const THEME_KEY = "wordstep_theme";

  const app = document.getElementById("app");
  const topBar = document.getElementById("topBar");
  const main = document.getElementById("mainContent");
  const modalRoot = document.getElementById("modalRoot");
  const toastRoot = document.getElementById("toastRoot");

  let state = loadState();
  let firebaseUser = null;
  let pendingDisplayName = null;
  let authReady = false;
  let cloudReady = false;
  let currentPage = {
    type: "home",
    folderId: null
  };

  let quizSession = null;
  let toastTimer = null;
  let saveTimer = null;

  initTheme();
  registerPWA();
  initFirebase();


  function defaultState() {
    return {
      currentUser: null,
      users: {},
      theme: localStorage.getItem(THEME_KEY) || "light"
    };
  }


  function loadState() {
    try {
      const raw =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem("wordstep_data_v1");

      if (!raw) {
        return defaultState();
      }

      const parsed = JSON.parse(raw);

      return {
        ...defaultState(),
        ...parsed,
        users: parsed.users || {}
      };
    } catch (error) {
      console.error("저장 데이터를 읽지 못했습니다.", error);
      return defaultState();
    }
  }


  function persistLocalState() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(state)
    );
  }


  function saveState() {
    persistLocalState();

    if (
      !firebaseUser ||
      !cloudReady ||
      !window.firebaseDb
    ) {
      return;
    }

    clearTimeout(saveTimer);

    saveTimer = setTimeout(async () => {
      try {
        const user = getCurrentUser();

        await window.firebaseDb
          .collection("users")
          .doc(firebaseUser.uid)
          .set(
            {
              profile: {
                name: user?.name || firebaseUser.displayName || firebaseUser.email || "사용자",
                email: firebaseUser.email || ""
              },
              folders: user?.folders || [],
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            },
            { merge: true }
          );
      } catch (error) {
        console.error("클라우드 저장 실패:", error);
        toast("클라우드 저장에 실패했습니다. 인터넷 연결을 확인해 주세요.");
      }
    }, 250);
  }


  function initFirebase() {
    if (
      !window.firebase ||
      !window.firebaseConfig ||
      String(window.firebaseConfig.apiKey || "").startsWith("YOUR_")
    ) {
      renderFirebaseSetupError();
      return;
    }

    try {
      firebase.initializeApp(window.firebaseConfig);

      window.firebaseAuth = firebase.auth();
      window.firebaseDb = firebase.firestore();

      window.firebaseAuth.onAuthStateChanged(async user => {
        firebaseUser = user;
        authReady = true;
        cloudReady = false;

        if (!user) {
          state = defaultState();
          initTheme();
          currentPage = { type: "home", folderId: null };
          quizSession = null;
          render();
          return;
        }

        await loadCloudState(user);
      });
    } catch (error) {
      console.error("Firebase 초기화 실패:", error);
      renderFirebaseSetupError(
        "Firebase 초기화에 실패했습니다. firebase-config.js의 설정을 확인해 주세요."
      );
    }
  }


  async function loadCloudState(user) {
    try {
      const snapshot = await window.firebaseDb
        .collection("users")
        .doc(user.uid)
        .get();

      const localState = loadState();
      const localUser =
        localState.currentUser
          ? localState.users[localState.currentUser]
          : null;

      let displayName =
        pendingDisplayName ||
        user.displayName ||
        localUser?.name ||
        user.email?.split("@")[0] ||
        "사용자";

      if (snapshot.exists) {
        const data = snapshot.data() || {};

        displayName =
          data.profile?.name ||
          displayName;

        state = {
          currentUser: displayName,
          users: {
            [displayName]: {
              name: displayName,
              folders: Array.isArray(data.folders)
                ? data.folders
                : []
            }
          },
          theme: localStorage.getItem(THEME_KEY) || "light"
        };
      } else {
        const folders =
          Array.isArray(localUser?.folders)
            ? localUser.folders
            : [];

        state = {
          currentUser: displayName,
          users: {
            [displayName]: {
              name: displayName,
              folders
            }
          },
          theme: localStorage.getItem(THEME_KEY) || "light"
        };

        await window.firebaseDb
          .collection("users")
          .doc(user.uid)
          .set({
            profile: {
              name: displayName,
              email: user.email || ""
            },
            folders,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
      }

      cloudReady = true;
      pendingDisplayName = null;
      persistLocalState();
      initTheme();
      currentPage = { type: "home", folderId: null };
      quizSession = null;
      render();
    } catch (error) {
      console.error("클라우드 데이터를 불러오지 못했습니다:", error);
      cloudReady = false;
      renderCloudError();
    }
  }


  function renderFirebaseSetupError(message) {
    topBar.classList.add("hidden");

    main.innerHTML = `
      <section class="welcome">
        <div class="welcome-card">
          <div class="logo-mark">W</div>
          <h1>WordStep</h1>
          <p>
            여러 기기에서 데이터를 동기화하려면
            Firebase 연결 설정이 필요합니다.
          </p>
          <div class="empty-state" style="text-align:left">
            <strong>설정이 아직 완료되지 않았습니다.</strong>
            <p style="margin:8px 0 0">
              프로젝트 폴더의 <b>firebase-config.js</b>에
              Firebase 웹 앱 설정값을 입력한 뒤 GitHub Pages에 다시 올려 주세요.
            </p>
          </div>
          ${
            message
              ? `<p style="color:var(--red);font-size:13px;margin-top:15px">${escapeHTML(message)}</p>`
              : ""
          }
        </div>
      </section>
    `;
  }


  function renderCloudError() {
    topBar.classList.add("hidden");

    main.innerHTML = `
      <section class="welcome">
        <div class="welcome-card">
          <div class="logo-mark">!</div>
          <h1>데이터를 불러올 수 없습니다.</h1>
          <p>
            Firebase에서 학습 데이터를 가져오지 못했습니다.
            인터넷 연결과 Firebase 설정을 확인한 뒤 다시 시도해 주세요.
          </p>
          <button class="primary-btn" id="retryCloudBtn">
            다시 시도
          </button>
        </div>
      </section>
    `;

    document
      .getElementById("retryCloudBtn")
      ?.addEventListener("click", () => {
        if (firebaseUser) {
          loadCloudState(firebaseUser);
        }
      });
  }


  function initTheme() {
    document.documentElement.dataset.theme =
      state.theme || "light";
  }


  function registerPWA() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker
          .register("./service-worker.js")
          .catch(error => {
            console.warn(
              "Service Worker 등록 실패:",
              error
            );
          });
      });
    }
  }


  function escapeHTML(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }


  function normalizeText(value) {
    return String(value ?? "")
      .trim()
      .toLocaleLowerCase("ko-KR")
      .replace(/[.,!?;:]+$/g, "")
      .replace(/\s+/g, " ");
  }


  function getCurrentUser() {
    if (!state.currentUser) {
      return null;
    }

    return state.users[state.currentUser] || null;
  }


  function ensureUser(name) {
    const clean = name.trim();

    if (!clean) {
      return false;
    }

    if (!state.users[clean]) {
      state.users[clean] = {
        name: clean,
        folders: []
      };
    }

    state.currentUser = clean;

    saveState();

    return true;
  }


  function render() {
    const user = getCurrentUser();

    if (!user) {
      renderWelcome();
      return;
    }

    if (currentPage.type === "folder") {
      const folder = findFolder(
        currentPage.folderId
      );

      if (!folder) {
        currentPage = {
          type: "home",
          folderId: null
        };

        render();
        return;
      }

      renderFolder(folder);
      return;
    }

    if (currentPage.type === "quiz") {
      const folder = findFolder(
        currentPage.folderId
      );

      if (!folder) {
        currentPage = {
          type: "home",
          folderId: null
        };

        render();
        return;
      }

      renderQuizPage(folder);
      return;
    }

    renderHome();
  }


  function renderWelcome() {
    topBar.classList.add("hidden");

    main.innerHTML = `
      <section class="welcome">
        <div class="welcome-card">

          <div class="logo-mark">W</div>

          <h1>WordStep</h1>

          <p>
            영어 단어를 저장하고, 암기하고,
            여러 방식의 퀴즈로 복습해 보세요.
            <br>
            같은 계정으로 로그인하면 여러 기기에서
            학습 데이터가 자동으로 동기화됩니다.
          </p>

          <div class="auth-tabs">
            <button class="small-btn active" id="loginTabBtn">로그인</button>
            <button class="small-btn" id="registerTabBtn">회원가입</button>
          </div>

          <form id="authForm">

            <div class="field hidden" id="displayNameField">
              <label for="displayName">이름 또는 닉네임</label>
              <input
                id="displayName"
                maxlength="40"
                autocomplete="nickname"
                placeholder="예: student01"
              >
            </div>

            <div class="field">
              <label for="email">이메일</label>
              <input
                id="email"
                type="email"
                autocomplete="email"
                placeholder="example@email.com"
                required
              >
            </div>

            <div class="field">
              <label for="password">비밀번호</label>
              <input
                id="password"
                type="password"
                minlength="6"
                autocomplete="current-password"
                placeholder="6자 이상"
                required
              >
            </div>

            <button
              class="primary-btn full"
              type="submit"
              id="authSubmitBtn"
            >
              로그인
            </button>

          </form>

          <button
            class="small-btn"
            id="resetPasswordBtn"
            style="margin-top:12px"
          >
            비밀번호 재설정
          </button>

          <p
            id="authStatus"
            style="min-height:20px;margin:12px 0 0;font-size:13px"
          ></p>

        </div>
      </section>
    `;

    let mode = "login";

    const loginTab = document.getElementById("loginTabBtn");
    const registerTab = document.getElementById("registerTabBtn");
    const displayNameField = document.getElementById("displayNameField");
    const authSubmitBtn = document.getElementById("authSubmitBtn");
    const passwordInput = document.getElementById("password");
    const authForm = document.getElementById("authForm");
    const status = document.getElementById("authStatus");

    function setMode(nextMode) {
      mode = nextMode;

      const register = mode === "register";

      loginTab.classList.toggle("active", !register);
      registerTab.classList.toggle("active", register);
      displayNameField.classList.toggle("hidden", !register);
      authSubmitBtn.textContent = register ? "회원가입" : "로그인";
      passwordInput.autocomplete = register
        ? "new-password"
        : "current-password";
      status.textContent = "";
    }

    loginTab.addEventListener("click", () => setMode("login"));
    registerTab.addEventListener("click", () => setMode("register"));

    authForm.addEventListener("submit", async event => {
      event.preventDefault();

      if (!window.firebaseAuth) {
        status.textContent = "Firebase 연결이 아직 준비되지 않았습니다.";
        return;
      }

      const email =
        document.getElementById("email").value.trim();
      const password =
        document.getElementById("password").value;
      const displayName =
        document.getElementById("displayName")?.value.trim() || "";

      authSubmitBtn.disabled = true;
      status.textContent = "처리 중...";

      try {
        if (mode === "register") {
          if (!displayName) {
            throw new Error("이름 또는 닉네임을 입력해 주세요.");
          }

          pendingDisplayName = displayName;

          const credential =
            await window.firebaseAuth.createUserWithEmailAndPassword(
              email,
              password
            );

          await credential.user.updateProfile({
            displayName
          });
        } else {
          await window.firebaseAuth.signInWithEmailAndPassword(
            email,
            password
          );
        }
      } catch (error) {
        console.error(error);
        pendingDisplayName = null;
        status.textContent = firebaseAuthErrorMessage(error);
      } finally {
        authSubmitBtn.disabled = false;
      }
    });

    document
      .getElementById("resetPasswordBtn")
      .addEventListener("click", async () => {
        const email =
          document.getElementById("email").value.trim();

        if (!email) {
          status.textContent =
            "비밀번호를 재설정할 이메일을 입력해 주세요.";
          return;
        }

        try {
          await window.firebaseAuth.sendPasswordResetEmail(email);
          status.textContent =
            "비밀번호 재설정 이메일을 보냈습니다.";
        } catch (error) {
          console.error(error);
          status.textContent =
            firebaseAuthErrorMessage(error);
        }
      });
  }


  function firebaseAuthErrorMessage(error) {
    const code = error?.code || "";

    const messages = {
      "auth/email-already-in-use":
        "이미 사용 중인 이메일입니다.",
      "auth/invalid-email":
        "이메일 형식이 올바르지 않습니다.",
      "auth/weak-password":
        "비밀번호는 6자 이상이어야 합니다.",
      "auth/invalid-credential":
        "이메일 또는 비밀번호가 올바르지 않습니다.",
      "auth/user-not-found":
        "해당 계정이 없습니다.",
      "auth/wrong-password":
        "비밀번호가 올바르지 않습니다.",
      "auth/too-many-requests":
        "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요."
    };

    return (
      messages[code] ||
      error?.message ||
      "인증 중 오류가 발생했습니다."
    );
  }

  function renderTopBar(
    title,
    backToHome = true
  ) {
    topBar.classList.remove("hidden");

    topBar.innerHTML = `
      ${
        backToHome
          ? `
            <button
              class="icon-btn"
              id="backHomeBtn"
              title="개인 페이지"
            >
              ←
            </button>
          `
          : ""
      }

      <div class="brand">
        ${escapeHTML(title)}
      </div>

      <div class="top-actions">

        <button
          class="icon-btn"
          id="themeBtn"
          title="라이트/다크 모드"
        >
          ${state.theme === "dark" ? "☀" : "☾"}
        </button>

        <button
          class="icon-btn"
          id="userBtn"
          title="사용자 변경"
        >
          ${escapeHTML(state.currentUser)}
        </button>

      </div>
    `;

    const back =
      document.getElementById("backHomeBtn");

    if (back) {
      back.addEventListener("click", () => {
        quizSession = null;

        currentPage = {
          type: "home",
          folderId: null
        };

        render();
        scrollToTop();
      });
    }

    document
      .getElementById("themeBtn")
      .addEventListener(
        "click",
        toggleTheme
      );

    document
      .getElementById("userBtn")
      .addEventListener(
        "click",
        changeUser
      );
  }


  function renderHome() {
    const user = getCurrentUser();

    renderTopBar(
      "WordStep",
      false
    );

    const folders = user.folders;

    main.innerHTML = `
      <section>

        <div class="page-heading">

          <div>
            <h1>
              ${escapeHTML(user.name)}님의 학습
            </h1>

            <p>
              ${
                folders.length
                  ? `${folders.length}개의 학습이 있습니다.`
                  : "첫 학습을 만들어 보세요."
              }
            </p>
          </div>

          <button
            class="primary-btn"
            id="newFolderBtn"
          >
            + 새로운 학습
          </button>

        </div>

        ${
          folders.length
            ? `
              <div class="folder-grid">
                ${folders.map(folderCardHTML).join("")}
              </div>
            `
            : `
              <div class="empty-state">
                <strong>
                  아직 학습 폴더가 없습니다.
                </strong>

                새로운 학습을 만들면
                1일차부터 자동으로 번호가 붙습니다.
              </div>
            `
        }

      </section>

      <div class="back-top">
        <button
          id="goTopBtn"
          title="맨 위"
        >
          ↑
        </button>

        <button
          id="goBottomBtn"
          title="맨 아래"
        >
          ↓
        </button>
      </div>
    `;

    document
      .getElementById("newFolderBtn")
      .addEventListener(
        "click",
        createFolder
      );

    document
      .querySelectorAll("[data-open-folder]")
      .forEach(button => {
        button.addEventListener(
          "click",
          () => {
            openFolder(
              button.dataset.openFolder
            );
          }
        );
      });

    document
      .querySelectorAll("[data-rename-folder]")
      .forEach(button => {
        button.addEventListener(
          "click",
          () => {
            renameFolder(
              button.dataset.renameFolder
            );
          }
        );
      });

    bindScrollButtons();
  }


  function folderCardHTML(folder) {
    const progress =
      Number(folder.progress || 0);

    return `
      <article class="folder-card">

        <div class="folder-head">

          <div class="folder-icon">
            ▰
          </div>

          <div class="folder-title">

            <h3
              title="${escapeHTML(folder.name)}"
            >
              ${escapeHTML(folder.name)}
            </h3>

            <span>
              ${folder.day}일차 ·
              ${folder.words.length}단어
            </span>

          </div>

        </div>

        <div class="folder-progress">

          <div class="progress-track">
            <div
              class="progress-fill"
              style="width:${Math.max(
                0,
                Math.min(100, progress)
              )}%"
            ></div>
          </div>

          <div class="progress-meta">
            <span>
              듣기 퀴즈 최근 점수
            </span>

            <strong>
              ${progress}%
            </strong>
          </div>

        </div>

        <div class="card-actions">

          <button
            class="primary-btn"
            data-open-folder="${folder.id}"
          >
            학습 열기
          </button>

          <button
            class="outline-btn"
            data-rename-folder="${folder.id}"
          >
            이름 변경
          </button>

        </div>

      </article>
    `;
  }


  function createFolder() {
    const user = getCurrentUser();

    const nextDay =
      user.folders.length + 1;

    openModal(
      "새로운 학습 만들기",

      `
        <div class="field">

          <label for="newFolderName">
            학습 이름
          </label>

          <input
            id="newFolderName"
            maxlength="80"
            value="${escapeHTML(
              `${nextDay}일차`
            )}"
            autofocus
          >

        </div>
      `,

      "생성",

      () => {
        const name =
          document
            .getElementById("newFolderName")
            .value
            .trim()
          || `${nextDay}일차`;

        user.folders.push({
          id:
            crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random()}`,

          day: nextDay,

          name,

          words: [],

          progress: 0,

          quizHistory: {
            english: [],
            korean: [],
            listening: []
          }
        });

        saveState();

        closeModal();

        render();

        toast(
          "새로운 학습이 만들어졌습니다."
        );
      }
    );
  }


  function renameFolder(id) {
    const folder = findFolder(id);

    if (!folder) {
      return;
    }

    openModal(
      "학습 이름 변경",

      `
        <div class="field">

          <label for="renameFolderName">
            새 이름
          </label>

          <input
            id="renameFolderName"
            maxlength="80"
            value="${escapeHTML(
              folder.name
            )}"
            autofocus
          >

        </div>
      `,

      "저장",

      () => {
        const name =
          document
            .getElementById(
              "renameFolderName"
            )
            .value
            .trim();

        if (!name) {
          toast(
            "학습 이름을 입력해 주세요."
          );

          return;
        }

        folder.name = name;

        saveState();

        closeModal();

        render();

        toast(
          "학습 이름이 변경되었습니다."
        );
      }
    );
  }


  function openFolder(id) {
    quizSession = null;

    currentPage = {
      type: "folder",
      folderId: id
    };

    render();

    scrollToTop();
  }


  function findFolder(id) {
    const user = getCurrentUser();

    return (
      user?.folders.find(
        folder => folder.id === id
      ) || null
    );
  }


  function renderFolder(folder) {
    renderTopBar(
      folder.name,
      true
    );

    const sortedWords =
      [...folder.words].sort(
        compareWords
      );

    main.innerHTML = `
      <section>

        <div class="page-heading">

          <div>

            <h1>
              ${escapeHTML(folder.name)}
            </h1>

            <p>
              ${folder.day}일차 ·
              ${sortedWords.length}단어 ·
              듣기 퀴즈 최근 점수
              ${folder.progress}%
            </p>

          </div>

          <button
            class="primary-btn"
            id="addWordBtn"
          >
            + 단어 추가
          </button>

        </div>

        <div class="quiz-nav">

          <button data-mode="memorize">
            암기
          </button>

          <button data-mode="english">
            영어 퀴즈
          </button>

          <button data-mode="korean">
            한글 퀴즈
          </button>

          <button data-mode="listening">
            듣기 퀴즈
          </button>

        </div>

        <div class="word-toolbar">

          <div class="view-toggle">

            <button
              class="small-btn active"
              id="listViewBtn"
            >
              ☷ 목록형
            </button>

            <button
              class="small-btn"
              id="gridViewBtn"
            >
              ▦ 격자형
            </button>

          </div>

          <span class="spacer"></span>

          <span class="small-btn">
            총 ${sortedWords.length}단어
          </span>

        </div>

        ${
          sortedWords.length
            ? wordListHTML(sortedWords)
            : `
              <div class="empty-state">

                <strong>
                  아직 저장된 단어가 없습니다.
                </strong>

                오른쪽 위의
                <b>+ 단어 추가</b>로
                영어 단어와 한글 뜻을 입력하세요.

              </div>
            `
        }

      </section>

      <div class="back-top">

        <button
          id="goTopBtn"
          title="맨 위"
        >
          ↑
        </button>

        <button
          id="goBottomBtn"
          title="맨 아래"
        >
          ↓
        </button>

      </div>
    `;

    document
      .getElementById("addWordBtn")
      .addEventListener(
        "click",
        () => addWord(folder)
      );

    document
      .getElementById("listViewBtn")
      .addEventListener(
        "click",
        () =>
          setWordView(
            "list",
            sortedWords
          )
      );

    document
      .getElementById("gridViewBtn")
      .addEventListener(
        "click",
        () =>
          setWordView(
            "grid",
            sortedWords
          )
      );

    document
      .querySelectorAll("[data-mode]")
      .forEach(button => {
        button.addEventListener(
          "click",
          () => {

            if (!sortedWords.length) {
              toast(
                "먼저 단어를 추가해 주세요."
              );

              return;
            }

            startQuiz(
              folder,
              button.dataset.mode
            );
          }
        );
      });

    document
      .querySelectorAll("[data-speak]")
      .forEach(button => {
        button.addEventListener(
          "click",
          () =>
            speak(
              button.dataset.speak
            )
        );
      });

    bindScrollButtons();
  }


  function wordListHTML(words) {
    return `
      <div
        id="wordContainer"
        class="word-list"
      >

        ${words
          .map(
            (word, index) => `
              <article class="word-row">

                <div class="word-number">
                  ${index + 1}
                </div>

                <div class="word-en">
                  ${escapeHTML(
                    word.english
                  )}
                </div>

                <div class="word-ko">
                  ${escapeHTML(
                    word.korean
                  )}
                </div>

                <button
                  class="speak-btn"
                  data-speak="${escapeHTML(
                    word.english
                  )}"
                  title="발음 듣기"
                  aria-label="${escapeHTML(
                    word.english
                  )} 발음 듣기"
                >
                  🔊
                </button>

              </article>
            `
          )
          .join("")}

      </div>
    `;
  }


  function wordGridHTML(words) {
    return `
      <div
        id="wordContainer"
        class="word-grid"
      >

        ${words
          .map(
            (word, index) => `
              <article class="word-tile">

                <div class="tile-number">
                  ${index + 1}
                </div>

                <button
                  class="speak-btn tile-speak"
                  data-speak="${escapeHTML(
                    word.english
                  )}"
                  title="발음 듣기"
                  aria-label="${escapeHTML(
                    word.english
                  )} 발음 듣기"
                >
                  🔊
                </button>

                <div>

                  <div class="tile-en">
                    ${escapeHTML(
                      word.english
                    )}
                  </div>

                  <div class="tile-ko">
                    ${escapeHTML(
                      word.korean
                    )}
                  </div>

                </div>

              </article>
            `
          )
          .join("")}

      </div>
    `;
  }


  function setWordView(
    view,
    words
  ) {
    const container =
      document.getElementById(
        "wordContainer"
      );

    if (!container) {
      return;
    }

    container.outerHTML =
      view === "grid"
        ? wordGridHTML(words)
        : wordListHTML(words);

    document
      .getElementById(
        "listViewBtn"
      )
      .classList.toggle(
        "active",
        view === "list"
      );

    document
      .getElementById(
        "gridViewBtn"
      )
      .classList.toggle(
        "active",
        view === "grid"
      );

    document
      .querySelectorAll("[data-speak]")
      .forEach(button => {
        button.addEventListener(
          "click",
          () =>
            speak(
              button.dataset.speak
            )
        );
      });
  }


  function addWord(folder) {
    openModal(
      "새로운 단어 추가",

      `
        <div class="field">

          <label for="englishInput">
            영어
          </label>

          <input
            id="englishInput"
            maxlength="120"
            placeholder="예: architecture"
            autocomplete="off"
          >

        </div>

        <div class="field">

          <label for="koreanInput">
            한글 뜻
          </label>

          <input
            id="koreanInput"
            maxlength="240"
            placeholder="여러 뜻은 쉼표(,)로 구분"
            autocomplete="off"
          >

        </div>
      `,

      "저장",

      () => {
        const english =
          document
            .getElementById(
              "englishInput"
            )
            .value
            .trim();

        const korean =
          document
            .getElementById(
              "koreanInput"
            )
            .value
            .trim();

        if (!english || !korean) {
          toast(
            "영어와 한글 뜻을 모두 입력해 주세요."
          );

          return;
        }

        folder.words.push({
          id:
            crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random()}`,

          english,

          korean
        });

        folder.words.sort(
          compareWords
        );

        saveState();

        closeModal();

        render();

        toast(
          "단어가 저장되었습니다."
        );
      }
    );
  }


  function compareWords(a, b) {
    return a.english.localeCompare(
      b.english,
      "en",
      {
        sensitivity: "base"
      }
    );
  }


  function speak(word) {
    if (!("speechSynthesis" in window)) {
      toast(
        "이 브라우저에서는 음성 읽기를 지원하지 않습니다."
      );

      return;
    }

    window.speechSynthesis.cancel();

    const utterance =
      new SpeechSynthesisUtterance(
        word
      );

    utterance.lang = "en-US";
    utterance.rate = 0.85;
    utterance.pitch = 1;

    window.speechSynthesis.speak(
      utterance
    );
  }


  function startQuiz(
    folder,
    mode
  ) {
    const words =
      shuffle([
        ...folder.words
      ]);

    quizSession = {
      folderId: folder.id,
      mode,
      words,
      index: 0,
      correct: 0,
      answered: false,
      lastResult: null,
      startedAt: Date.now()
    };

    currentPage = {
      type: "quiz",
      folderId: folder.id
    };

    render();
  }


  function renderQuizPage(folder) {
    renderTopBar(
      folder.name,
      true
    );

    if (
      !quizSession ||
      quizSession.folderId !== folder.id
    ) {
      currentPage = {
        type: "folder",
        folderId: folder.id
      };

      render();

      return;
    }

    if (
      quizSession.index >=
      quizSession.words.length
    ) {
      renderQuizResult(folder);

      return;
    }

    const word =
      quizSession.words[
        quizSession.index
      ];

    const total =
      quizSession.words.length;

    const number =
      quizSession.index + 1;

    const mode =
      quizSession.mode;

    main.innerHTML = `
      <section>

        <div class="quiz-nav">

          ${quizModeButton(
            "memorize",
            "암기",
            mode
          )}

          ${quizModeButton(
            "english",
            "영어 퀴즈",
            mode
          )}

          ${quizModeButton(
            "korean",
            "한글 퀴즈",
            mode
          )}

          ${quizModeButton(
            "listening",
            "듣기 퀴즈",
            mode
          )}

        </div>

        <div class="study-card">

          <div class="quiz-topline">

            <span>
              ${number} / ${total}
            </span>

            <span>
              ${quizModeName(mode)}
            </span>

          </div>

          <div class="study-center">

            ${quizContentHTML(
              mode,
              word
            )}

          </div>

          <div
            id="quizAnswerArea"
            class="quiz-answer-area"
          ></div>

          <div
            id="quizFeedback"
            class="quiz-feedback"
            aria-live="polite"
          ></div>

          ${
            mode === "memorize"
              ? ""
              : quizProgressHTML(
                  quizSession.correct,
                  total
                )
          }

          <div
            class="study-actions"
            id="studyActions"
          ></div>

        </div>

      </section>
    `;

    setupQuizInteraction(
      folder,
      word
    );
  }


  function quizModeButton(
    mode,
    label,
    current
  ) {
    return `
      <button
        class="${
          mode === current
            ? "active"
            : ""
        }"
        data-quiz-mode="${mode}"
      >
        ${label}
      </button>
    `;
  }


  function quizModeName(mode) {
    return {
      memorize: "암기",
      english: "영어 퀴즈",
      korean: "한글 퀴즈",
      listening: "듣기 퀴즈"
    }[mode];
  }


  function quizContentHTML(
    mode,
    word
  ) {
    if (mode === "memorize") {
      return `
        <div>

          <div class="study-word">
            ${escapeHTML(
              word.english
            )}
          </div>

          <div class="study-meaning">
            ${escapeHTML(
              word.korean
            )}
          </div>

        </div>
      `;
    }

    if (mode === "english") {
      return `
        <div>
          <div class="study-meaning">
            ${escapeHTML(
              word.korean
            )}
          </div>
        </div>
      `;
    }

    if (mode === "korean") {
      return `
        <div>
          <div class="study-word">
            ${escapeHTML(
              word.english
            )}
          </div>
        </div>
      `;
    }

    return `
      <div>

        <button
          class="speak-btn big-speak"
          id="listenWordBtn"
          title="발음 듣기"
        >
          🔊
        </button>

        <div class="study-meaning">
          발음을 듣고 영어와 한글 뜻을 입력하세요.
        </div>

      </div>
    `;
  }


  function quizProgressHTML(
    correct,
    total
  ) {
    const percentage =
      total
        ? (correct / total) * 100
        : 0;

    return `
      <div class="quiz-progress">

        <div class="progress-track">

          <div
            class="progress-fill"
            id="quizProgressFill"
            style="width:${percentage}%"
          ></div>

        </div>

        <div class="progress-meta">

          <span>
            진행도
          </span>

          <strong
            id="quizProgressText"
          >
            ${correct} / ${total}
          </strong>

        </div>

      </div>
    `;
  }


  function setupQuizInteraction(
    folder,
    word
  ) {
    document
      .querySelectorAll("[data-quiz-mode]")
      .forEach(button => {

        button.addEventListener(
          "click",
          () => {

            if (quizSession.answered) {
              return;
            }

            startQuiz(
              folder,
              button.dataset.quizMode
            );
          }
        );

      });

    const actions =
      document.getElementById(
        "studyActions"
      );

    const answerArea =
      document.getElementById(
        "quizAnswerArea"
      );

    if (
      quizSession.mode ===
      "memorize"
    ) {
      actions.innerHTML = `
        <button
          class="speak-btn big-speak"
          id="memorizeSpeak"
          title="발음 듣기"
        >
          🔊
        </button>

        <button
          class="primary-btn"
          id="nextMemorize"
        >
          다음 단어
        </button>
      `;

      document
        .getElementById(
          "memorizeSpeak"
        )
        .addEventListener(
          "click",
          () =>
            speak(
              word.english
            )
        );

      document
        .getElementById(
          "nextMemorize"
        )
        .addEventListener(
          "click",
          nextQuizWord
        );

      return;
    }

    if (
      quizSession.mode ===
      "english"
    ) {
      answerArea.innerHTML = `
        <div class="field">

          <label for="answerInput">
            영어 입력
          </label>

          <input
            id="answerInput"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            placeholder="영어 단어를 입력하세요"
          >

        </div>
      `;
    }

    else if (
      quizSession.mode ===
      "korean"
    ) {
      answerArea.innerHTML = `
        <div class="field">

          <label for="answerInput">
            한글 뜻 입력
          </label>

          <input
            id="answerInput"
            autocomplete="off"
            placeholder="한글 뜻을 입력하세요"
          >

        </div>
      `;
    }

    else {
      answerArea.innerHTML = `
        <div class="dual-input">

          <div class="field">

            <label for="englishAnswer">
              영어
            </label>

            <input
              id="englishAnswer"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              placeholder="들은 단어를 입력하세요"
            >

          </div>

          <div class="field">

            <label for="koreanAnswer">
              한글 뜻
            </label>

            <input
              id="koreanAnswer"
              autocomplete="off"
              placeholder="한글 뜻을 입력하세요"
            >

          </div>

        </div>
      `;

      document
        .getElementById(
          "listenWordBtn"
        )
        .addEventListener(
          "click",
          () =>
            speak(
              word.english
            )
        );
    }

    actions.innerHTML = `
      <button
        class="primary-btn"
        id="submitQuizAnswer"
      >
        정답 확인
      </button>
    `;

    document
      .getElementById(
        "submitQuizAnswer"
      )
      .addEventListener(
        "click",
        () =>
          submitQuizAnswer(
            folder,
            word
          )
      );

    const inputs =
      answerArea.querySelectorAll(
        "input"
      );

    inputs.forEach(input => {

      input.addEventListener(
        "keydown",
        event => {

          if (
            event.key ===
            "Enter"
          ) {
            submitQuizAnswer(
              folder,
              word
            );
          }

        }
      );

    });

    inputs[0]?.focus();
  }


  function submitQuizAnswer(
    folder,
    word
  ) {
    if (quizSession.answered) {
      return;
    }

    let correct = false;
    let partialMeaning = false;
    let extraMeaning = "";

    if (
      quizSession.mode ===
      "english"
    ) {
      const answer =
        normalizeText(
          document
            .getElementById(
              "answerInput"
            )
            .value
        );

      correct =
        answer ===
        normalizeText(
          word.english
        );
    }

    else if (
      quizSession.mode ===
      "korean"
    ) {
      const answers =
        splitMeanings(
          document
            .getElementById(
              "answerInput"
            )
            .value
        ).map(normalizeText);

      const meanings =
        splitMeanings(
          word.korean
        );

      const normalizedMeanings =
        meanings.map(
          normalizeText
        );

      const validAnswers =
        answers.filter(
          answer =>
            normalizedMeanings.includes(
              answer
            )
        );

      const hasInvalidAnswer =
        answers.some(
          answer =>
            !normalizedMeanings.includes(
              answer
            )
        );

      correct =
        answers.length > 0 &&
        validAnswers.length ===
          answers.length &&
        !hasInvalidAnswer;

      if (
        correct &&
        meanings.length >
          validAnswers.length
      ) {
        partialMeaning = true;

        const omitted =
          meanings.filter(
            meaning =>
              !validAnswers.includes(
                normalizeText(
                  meaning
                )
              )
          );

        extraMeaning =
          omitted.join(", ");
      }
    }

    else {
      const english =
        normalizeText(
          document
            .getElementById(
              "englishAnswer"
            )
            .value
        );

      const koreanAnswers =
        splitMeanings(
          document
            .getElementById(
              "koreanAnswer"
            )
            .value
        ).map(normalizeText);

      const meanings =
        splitMeanings(
          word.korean
        );

      const normalizedMeanings =
        meanings.map(
          normalizeText
        );

      const validKoreanAnswers =
        koreanAnswers.filter(
          answer =>
            normalizedMeanings.includes(
              answer
            )
        );

      const hasInvalidKoreanAnswer =
        koreanAnswers.some(
          answer =>
            !normalizedMeanings.includes(
              answer
            )
        );

      const englishCorrect =
        english ===
        normalizeText(
          word.english
        );

      const koreanCorrect =
        koreanAnswers.length > 0 &&
        validKoreanAnswers.length ===
          koreanAnswers.length &&
        !hasInvalidKoreanAnswer;

      correct =
        englishCorrect &&
        koreanCorrect;

      if (
        koreanCorrect &&
        meanings.length >
          validKoreanAnswers.length
      ) {
        partialMeaning = true;

        const omitted =
          meanings.filter(
            meaning =>
              !validKoreanAnswers.includes(
                normalizeText(
                  meaning
                )
              )
          );

        extraMeaning =
          omitted.join(", ");
      }
    }

    quizSession.answered = true;

    quizSession.lastResult = {
      correct,
      partialMeaning,
      extraMeaning
    };

    if (correct) {
      quizSession.correct += 1;
    }

    const feedback =
      document.getElementById(
        "quizFeedback"
      );

    feedback.className =
      `quiz-feedback ${
        correct
          ? "correct"
          : "wrong"
      }`;

    if (correct) {

      feedback.textContent =
        partialMeaning
          ? `정답입니다. 다른 뜻도 있어요: ${extraMeaning}`
          : "정답입니다.";

    }

    else {

      feedback.textContent =
        `오답입니다. 정답: ${word.english} · ${word.korean}`;

    }

    const progressText =
      document.getElementById(
        "quizProgressText"
      );

    const progressFill =
      document.getElementById(
        "quizProgressFill"
      );

    if (progressText) {
      progressText.textContent =
        `${quizSession.correct} / ${quizSession.words.length}`;
    }

    if (progressFill) {
      progressFill.style.width =
        `${
          (quizSession.correct /
            quizSession.words.length) *
          100
        }%`;
    }

    document
      .querySelectorAll(
        "#quizAnswerArea input"
      )
      .forEach(
        input =>
          input.disabled = true
      );

    const submit =
      document.getElementById(
        "submitQuizAnswer"
      );

    if (submit) {
      submit.remove();
    }

    const actions =
      document.getElementById(
        "studyActions"
      );

    actions.innerHTML = `
      <button
        class="primary-btn"
        id="nextQuizWord"
      >
        ${
          quizSession.index + 1 >=
          quizSession.words.length
            ? "결과 보기"
            : "다음 단어"
        }
      </button>
    `;

    document
      .getElementById(
        "nextQuizWord"
      )
      .addEventListener(
        "click",
        nextQuizWord
      );
  }


  function nextQuizWord() {
    if (!quizSession) {
      return;
    }

    quizSession.index += 1;
    quizSession.answered = false;

    render();
  }


  function renderQuizResult(folder) {
    const total =
      quizSession.words.length;

    const score =
      quizSession.correct;

    const history =
      folder.quizHistory?.[
        quizSession.mode
      ] || [];

    const previous =
      history.length
        ? history[
            history.length - 1
          ].correct
        : null;

    const difference =
      previous === null
        ? null
        : score - previous;

    main.innerHTML = `
      <section>

        <div class="result-card">

          <div class="logo-mark">
            ✓
          </div>

          <h2>
            ${quizModeName(
              quizSession.mode
            )} 완료
          </h2>

          <div class="result-score">
            ${score} / ${total}
          </div>

          <p>
            ${
              score === total
                ? "모든 단어를 맞혔습니다."
                : `${total - score}개 단어를 다시 복습해 보세요.`
            }
          </p>

          ${
            previous === null
              ? `
                <p
                  class="muted"
                >
                  이번 결과가 이 퀴즈의
                  첫 기록입니다.
                </p>
              `
              : `
                <div class="result-comparison">

                  <div class="compare-box">
                    지난번 정답
                    <strong>
                      ${previous}
                    </strong>
                  </div>

                  <div class="compare-box">
                    변화
                    <strong>
                      ${
                        difference > 0
                          ? "+"
                          : ""
                      }${difference}
                    </strong>
                  </div>

                </div>

                <p>
                  ${comparisonText(
                    difference,
                    total
                  )}
                </p>
              `
          }

          <div
            class="card-actions"
            style="margin-top:20px"
          >

            <button
              class="primary-btn"
              id="retryQuizBtn"
            >
              다시 풀기
            </button>

            <button
              class="outline-btn"
              id="backFolderBtn"
            >
              단어 목록
            </button>

          </div>

        </div>

      </section>
    `;

    recordQuizResult(
      folder,
      quizSession.mode,
      score,
      total
    );

    document
      .getElementById(
        "retryQuizBtn"
      )
      .addEventListener(
        "click",
        () =>
          startQuiz(
            folder,
            quizSession.mode
          )
      );

    document
      .getElementById(
        "backFolderBtn"
      )
      .addEventListener(
        "click",
        () => {

          quizSession = null;

          currentPage = {
            type: "folder",
            folderId: folder.id
          };

          render();
        }
      );
  }


  function comparisonText(
    difference,
    total
  ) {
    if (difference > 0) {
      return `
        지난번보다 ${difference}개 더 맞혔고,
        ${difference}개 덜 틀렸습니다.
      `;
    }

    if (difference < 0) {
      return `
        지난번보다 ${Math.abs(difference)}
        개 덜 맞혔고,
        ${Math.abs(difference)}개 더 틀렸습니다.
      `;
    }

    return `
      지난번과 정답 개수가 같고,
      틀린 개수도 같습니다.
    `;
  }


  function recordQuizResult(
    folder,
    mode,
    correct,
    total
  ) {
    if (!folder.quizHistory) {
      folder.quizHistory = {
        english: [],
        korean: [],
        listening: [],
        memorize: []
      };
    }

    if (!folder.quizHistory[mode]) {
      folder.quizHistory[mode] = [];
    }

    const history =
      folder.quizHistory[mode];

    const last =
      history[
        history.length - 1
      ];

    const currentKey =
      `${quizSession.startedAt}-${mode}`;

    if (
      last?.sessionKey ===
      currentKey
    ) {
      return;
    }

    history.push({
      sessionKey: currentKey,
      correct,
      total,
      at: Date.now()
    });

    if (history.length > 50) {
      history.shift();
    }

    if (
      mode === "listening"
    ) {
      folder.progress =
        total
          ? Math.round(
              (correct / total) *
              100
            )
          : 0;
    }

    saveState();
  }


  function splitMeanings(value) {
    return String(value)
      .split(",")
      .map(
        item => item.trim()
      )
      .filter(Boolean);
  }


  function shuffle(array) {
    for (
      let i = array.length - 1;
      i > 0;
      i -= 1
    ) {
      const j =
        Math.floor(
          Math.random() *
            (i + 1)
        );

      [
        array[i],
        array[j]
      ] = [
        array[j],
        array[i]
      ];
    }

    return array;
  }


  function toggleTheme() {
    state.theme =
      state.theme === "dark"
        ? "light"
        : "dark";

    document.documentElement.dataset.theme =
      state.theme;

    localStorage.setItem(
      THEME_KEY,
      state.theme
    );

    saveState();

    render();
  }


  function changeUser() {
    const name =
      getCurrentUser()?.name ||
      firebaseUser?.displayName ||
      firebaseUser?.email ||
      "사용자";

    openModal(
      "계정",
      `
        <div>
          <p style="margin:0 0 8px">
            <strong>${escapeHTML(name)}</strong>
          </p>
          <p style="color:var(--muted);font-size:13px;margin:0">
            ${escapeHTML(firebaseUser?.email || "")}
          </p>
          <p style="color:var(--muted);font-size:13px;margin:14px 0 0">
            같은 계정으로 로그인하면 다른 기기에서도
            동일한 학습 데이터를 사용할 수 있습니다.
          </p>
        </div>
      `,
      "로그아웃",
      async () => {
        closeModal();

        try {
          await window.firebaseAuth.signOut();
          toast("로그아웃되었습니다.");
        } catch (error) {
          console.error("로그아웃 실패:", error);
          toast("로그아웃에 실패했습니다.");
        }
      }
    );
  }

  function openModal(
    title,
    body,
    confirmText,
    onConfirm
  ) {
    modalRoot.innerHTML = `
      <div
        class="modal-backdrop"
        id="modalBackdrop"
      >

        <div
          class="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modalTitle"
        >

          <h3 id="modalTitle">
            ${escapeHTML(title)}
          </h3>

          ${body}

          <div class="modal-actions">

            <button
              class="outline-btn"
              id="modalCancel"
            >
              취소
            </button>

            <button
              class="primary-btn"
              id="modalConfirm"
            >
              ${escapeHTML(
                confirmText
              )}
            </button>

          </div>

        </div>

      </div>
    `;

    document
      .getElementById(
        "modalCancel"
      )
      .addEventListener(
        "click",
        closeModal
      );

    document
      .getElementById(
        "modalConfirm"
      )
      .addEventListener(
        "click",
        onConfirm
      );

    document
      .getElementById(
        "modalBackdrop"
      )
      .addEventListener(
        "click",
        event => {

          if (
            event.target.id ===
            "modalBackdrop"
          ) {
            closeModal();
          }

        }
      );

    const autofocus =
      modalRoot.querySelector(
        "[autofocus]"
      );

    setTimeout(
      () =>
        autofocus?.focus(),
      0
    );
  }


  function closeModal() {
    modalRoot.innerHTML = "";
  }


  function toast(message) {
    clearTimeout(
      toastTimer
    );

    toastRoot.innerHTML = `
      <div class="toast">
        ${escapeHTML(message)}
      </div>
    `;

    toastTimer =
      setTimeout(
        () => {
          toastRoot.innerHTML =
            "";
        },
        2400
      );
  }


  function bindScrollButtons() {
    document
      .getElementById(
        "goTopBtn"
      )
      ?.addEventListener(
        "click",
        scrollToTop
      );

    document
      .getElementById(
        "goBottomBtn"
      )
      ?.addEventListener(
        "click",
        () =>
          window.scrollTo({
            top:
              document.documentElement
                .scrollHeight,
            behavior:
              "smooth"
          })
      );
  }


  function scrollToTop() {
    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  }

})();
