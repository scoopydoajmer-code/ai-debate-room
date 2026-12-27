
const topicInput = document.getElementById("topic");
const roundsInput = document.getElementById("rounds");
const firstInput = document.getElementById("first");
const startButton = document.getElementById("startDebate");
const output = document.getElementById("debateOutput");
const status = document.getElementById("status");

startButton.addEventListener("click", async () => {
  const topic = topicInput.value.trim();
  const rounds = Number(roundsInput.value) || 4;
  const first = firstInput.value || "chatgpt";

  if (!topic) {
    status.textContent = "Please enter a debate topic.";
    return;
  }

  startButton.disabled = true;
  output.innerHTML = "";
  status.textContent = "Debate is starting...";

  try {
    const response = await fetch("/api/debate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, rounds, first })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Debate failed.");
    }

    data.turns.forEach((turn) => {
      const card = document.createElement("div");
      card.className = "debate-card";

      const heading = document.createElement("h3");
      heading.textContent =
        `${turn.speaker === "chatgpt" ? "ChatGPT" : "Gemini"} — Round ${turn.round}`;

      const message = document.createElement("p");
      message.textContent = turn.text;

      card.append(heading, message);
      output.appendChild(card);
    });

    status.textContent = "Debate completed!";
  } catch (error) {
    status.textContent = "Error: " + error.message;
  } finally {
    startButton.disabled = false;
  }
});
