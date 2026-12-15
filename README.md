**GitHub Repository:** https://github.com/highk1nda/HCI_GroupWork


# 3D Demo — HCI Group Work

This Human-Computer Interaction (HCI) project is a browser-based 3D editor that allows users to create and manipulate 3D objects using mouse and keyboard, chat, voice commands and hand gestures.

Users can add, move, rotate, resize, recolour and delete objects. The application also supports undo/redo, action history, scene saving and workspace navigation.

The application is developed using HTML(2.2%), CSS(7.1%), JavaScript(89%), Python(1.7%) with Three.js for 3D rendering and MediaPipe for hand tracking and gesture recognition..

The main objective of this project is to explore and evaluate the usability, accuracy and effectiveness of different interaction methods within a 3D editing environment.



## Software Requirements

- Python 3
- Google Chrome with WebGL support
- Webcam for hand gestures
- Microphone for voice commands
- Internet connection for required CDN libraries
- Node.js 22+ (optional, for automated analysis scripts)
- Optional AI providers: Claude, Ollama or LM Studio (see [AI Setup Guide](AI_SETUP_GUIDE.md)).



## Installation and Running Instructions

### 1. Clone the repository 

Open a terminal and run:

```powershell
git clone https://github.com/highk1nda/HCI_GroupWork.git
cd HCI_GroupWork
```

Alternatively, download the repository as a ZIP file from GitHub and extract it.

### 2. Open the project

Open the HCI_GroupWork folder in Visual Studio Code.

Make sure Python 3 and Google Chrome are installed.

### 3. Start the application

Open a terminal in the project folder and run:

```powershell
python -m http.server 5173
```

### 4. Access the application

Open Google Chrome and navigate to:

http://localhost:5173

Allow camera and microphone permissions if using hand gestures or voice commands.


### 5. Stop the application

Press Ctrl+C in the terminal to stop the local server.


## Chat and voice commands

Type in the AI assistant panel, or click **Mic** and hold Space (or the mic button) to speak.
Every sentence goes through the same `handle(text, source)` (`src/ai/handle.js`):

1. **Simple questions** ("how many cubes?", "what's selected?", "what's in the scene?",
   "what color is the heart?") are answered straight from the scene.
2. **Premade commands** run instantly, offline and free, also several in one sentence:
   "add 3 blue cones", "add a cube and make it red", "add a heart, paint it purple and rotate it 90 degrees",
   "make it twice as big", "move it 2 left", "delete all cubes", "undo", "zoom in".
3. **Anything else** goes to the AI as a whole sentence, e.g. "make the biggest sphere green",
   "line up three cubes in a row".

One sentence = one undo step, labelled with the sentence in Past actions. If the AI's answer has an invalid
step, or creates objects you didn't ask for, nothing runs and the chat says why.

### Choosing the AI

The switch at the top of the chat picks **Claude · Ollama · LM Studio**. Each has a status dot
(green = reachable, grey = offline, amber = answering). The gear sets the address and model,
tests the connection, and turns on *fallback* (if the chosen AI doesn't answer, try the others).
The choice is saved in the browser (`localStorage` key `demo3d.ai`). Under each reply you see
which AI answered and how long it took.

| | Claude | Ollama | LM Studio |
| --- | --- | --- | --- |
| Start it | `cd bridge` then `python bridge.py` ([bridge/README.md](bridge/README.md)) | Ollama app running, `ollama pull qwen3.5:4b` | Developer tab, start server, Enable CORS |
| Address | localhost:8787 | localhost:11434 | localhost:1234 |
| Cost / internet | your Claude plan / needed | free / offline | free / offline |

The Claude bridge is **personal and local only**: it uses your Claude Code login and plan limits.
Never deploy it or share it. Premade commands work even when no AI is running.

The plans: `plan_folders/chat-voice-commands-plan.pdf`, `plan_folders/3D_Demo_-_AI_Selection_Plan.pdf`.



## Expected Output

When the application is launched, an interactive 3D workspace should appear, allowing users to create and manipulate 3D objects.

The application should provide the following functionalities:

- Adding and deleting 3D objects.
- Moving, rotating and resizing objects.
- Changing object colours.
- Selecting multiple objects.
- Rotating and zooming the workspace.
- Undoing and redoing actions.
- Viewing the history of performed actions.
- Saving created scenes.
- Switching between different input methods:
  - Mouse and keyboard.
  - Voice commands.
  - Hand gestures.
  - Voice commands and hand gestures.

All supported input methods should allow users to interact with the 3D environment and perform the supported editing operations.

![Program](Documentation/Workspace.png)

## Analysis Reproduction Instructions

### Testing Tasks

The participant testing consisted of four tasks:

1. Place an object.
2. Resize an object.
3. Change the colour of an object.
4. Recreate three provided tree designs:
   - [Tree 1](Documentation/tree1.png)
   - [Tree 2](Documentation/tree2.png)
   - [Tree 3](Documentation/tree3.png)

### Testing Procedure

1. Launch the application using the running instructions.
2. Select the input method being evaluated.
3. Provide the participant with the task instructions and reference images, where applicable.
4. Ask the participant to complete the task.
5. Start a timer when the participant begins the task and stop it when the participant indicates that they have finished.
6. During the task, record the number of mistakes made by the participant, including:
   - Inserting the wrong object.
   - Using undo or redo.
   - Selecting the wrong colour.
   - Pressing the wrong button.
   - Performing an incorrect gesture.
   - Giving an incorrect command.
7. For Task 4 only, evaluate the accuracy of each completed tree separately using the scoring system described in the Accuracy Evaluation section. The evaluation can be performed manually or with AI assistance, using the same assessment criteria.
8. Repeat steps 3–7 until all tasks have been completed for the selected input method.
9. After completing all tasks with the selected input method, ask the participant to rate their fatigue on a scale from 1 to 10:
   - 1 — Not tired at all.
   - 10 — Completely exhausted.
10. Repeat steps 2–9 for each remaining input method.
11. Once all input methods have been evaluated, ask the participant to complete the following questionnaire:

   https://forms.gle/anXhoWCELMtrpJy9A

### Accuracy Evaluation

Accuracy is evaluated separately for each tree in Task 4 using the following criteria:

| Criterion | Maximum points |
| --- | --- |
| Correct colour | 5 |
| Correct position | 5 |
| Correct size | 5 |
| Correct number of objects | 5 |
| Total | 20 |

The accuracy percentage is calculated as:

Accuracy (%) = (Awarded points / Maximum points) × 100

### Data Analysis

The collected results are used to calculate and compare the following metrics for each input method:

- Average task completion time.
- Average number of mistakes.
- Average accuracy percentage (Task 4).
- Average fatigue rating.

The average for each metric in each task is calculated by dividing the sum of all recorded values by the number of corresponding observations.

The questionnaire responses are used to evaluate the participants' experience and preferences regarding the different input methods.

### Data Location

Our participant testing results can be found here:

https://docs.google.com/spreadsheets/u/0/d/13xohE_qYS5Hb3lQjFhnuV5jBjV551ngcoY7dPc4FNUY/edit

Our participant questionnaire results can be found here:

https://docs.google.com/spreadsheets/u/0/d/18xgOUXh8WfX0lOxzu1jBLHjTDOgDEFUfmnfT1LgxywA/edit




## Anonymised Logged Data

During participant testing, the following data was collected:

- Participant ID.
- Input method used.
- Task completion time.
- Number of mistakes.
- Accuracy scores for Task 4.
- Fatigue rating (1–10).
- Questionnaire responses.

### Data Location

[Participant testing results](https://docs.google.com/spreadsheets/u/0/d/13xohE_qYS5Hb3lQjFhnuV5jBjV551ngcoY7dPc4FNUY/edit)

[Participant questionnaire results](https://docs.google.com/spreadsheets/u/0/d/18xgOUXh8WfX0lOxzu1jBLHjTDOgDEFUfmnfT1LgxywA/edit)

### Data Anonymisation

Participants are identified using anonymous IDs rather than their real names. Personal information, such as names and email addresses, is excluded from the shared datasets.

The collected data is used for academic purposes to evaluate and compare the different interaction methods.



## AI-use Statement

ChatGPT and Claude were used to assist with the development of this project.

Artificial intelligence tools were used to assist with:

- Generating and improving source code.
- Debugging and resolving programming issues.
- Implementing application functionalities.
- Improving technical documentation within the application's repository
- Explaining programming concepts and technical solutions.
- Assisting with the accuracy evaluation of Task 4.

The application itself also integrates three optional AI providers:

- Claude
- Ollama
- LM Studio

These providers allow users to interact with the 3D environment through natural language commands.
