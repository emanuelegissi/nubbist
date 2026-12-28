CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  full_name TEXT NOT NULL,
  private_notes TEXT
);
CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  CHECK (ends_on >= starts_on)
);
CREATE TABLE enrolments (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  PRIMARY KEY (course_id, employee_id)
);
CREATE TABLE department_managers (
  user_id TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  PRIMARY KEY (user_id, department_id)
);
